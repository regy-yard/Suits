import crypto from "node:crypto";
import {
  applyAction,
  createTable,
  endSession,
  joinTable,
  maybeStartNextHand,
  pauseTable,
  playerByToken,
  rebuy,
  removePlayer,
  resumeTable,
  setSittingOut,
  startSession,
  timeoutAction,
  updateBlinds,
  updateSettings,
  viewFor,
  type Action,
  type Table,
} from "../engine/game.ts";
import { sql, withTransaction, type Queryable } from "../lib/db.ts";

const OPEN_TABLE_LIMIT = 80;
const AWAY_MS = 8_000;

type StoredTable = Table & { seen?: Record<string, number> };

type TableRow = {
  state: StoredTable;
};

function randomInt(max: number): number {
  return crypto.randomInt(max);
}

function token(): string {
  return crypto.randomBytes(18).toString("base64url");
}

function tableCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i += 1) code += alphabet[crypto.randomInt(alphabet.length)];
  return code;
}

function httpError(message: string, status: number): Error & { status: number } {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  return error;
}

export function statusOf(error: unknown): number {
  if (error && typeof error === "object" && "status" in error && typeof error.status === "number") return error.status;
  const message = error instanceof Error ? error.message : "";
  if (message.includes("closed")) return 410;
  if (message.startsWith("No table")) return 404;
  return 400;
}

function markPresence(table: StoredTable, playerId: string, now: number) {
  table.seen ??= {};
  table.seen[playerId] = now;
  for (const player of table.players) {
    const seen = table.seen[player.id] ?? 0;
    player.connected = !player.removed && now - seen < AWAY_MS;
  }
}

function advance(table: StoredTable, now: number) {
  timeoutAction(table, now);
  maybeStartNextHand(table, randomInt, now);
}

async function loadByInvite(tx: Queryable, invite: string): Promise<StoredTable> {
  const rows = await tx.query<TableRow>("select state from poker_tables where invite_token = $1 for update", [invite]);
  const table = rows.rows[0]?.state;
  if (!table) throw httpError("No table for that link", 404);
  return table;
}

async function saveTable(tx: Queryable, table: StoredTable) {
  await tx.query(
    "update poker_tables set state = $2::jsonb, closed = $3, code = $4, updated_at = now() where id = $1",
    [table.id, JSON.stringify(table), table.closed || table.phase === "ended", table.code],
  );
}

export async function createHostedTable(body: Record<string, unknown>) {
  const open = await sql<{ count: string }>("select count(*)::text as count from poker_tables where closed = false");
  if (Number(open[0]?.count ?? 0) >= OPEN_TABLE_LIMIT) {
    throw httpError("Too many open tables right now. End a session and try again.", 429);
  }

  for (let attempt = 0; attempt < 8; attempt += 1) {
    const table = createTable({
      name: String(body.name ?? ""),
      hostName: String(body.hostName ?? ""),
      buyInDollars: Number(body.buyInDollars),
      chipsPerDollar: body.chipsPerDollar === undefined ? undefined : Number(body.chipsPerDollar),
      startingStack: body.startingStack === undefined ? undefined : Number(body.startingStack),
      smallBlind: body.smallBlind === undefined ? undefined : Number(body.smallBlind),
      bigBlind: body.bigBlind === undefined ? undefined : Number(body.bigBlind),
      code: tableCode(),
      inviteToken: token(),
      hostToken: token(),
      playerToken: token(),
    }) as StoredTable;
    const host = table.players[0];
    markPresence(table, host.id, Date.now());
    try {
      await sql(
        "insert into poker_tables (id, invite_token, code, closed, state) values ($1, $2, $3, false, $4::jsonb)",
        [table.id, table.inviteToken, table.code, JSON.stringify(table)],
      );
      return {
        inviteToken: table.inviteToken,
        code: table.code,
        hostToken: table.hostToken,
        playerToken: host.token,
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!message.includes("duplicate") && !message.includes("unique")) throw error;
    }
  }
  throw httpError("Could not create table", 500);
}

export async function publicLobby(invite: string) {
  const rows = await sql<TableRow>("select state from poker_tables where invite_token = $1", [invite]);
  const table = rows[0]?.state;
  if (!table) throw httpError("No table for that link", 404);
  return {
    name: table.name,
    code: table.code,
    closed: table.closed || table.phase === "ended",
    buyInCents: table.buyInCents,
    seatsTaken: table.players.filter((player) => !player.removed).length,
    phase: table.phase,
  };
}

export async function joinHostedTable(body: Record<string, unknown>) {
  const invite = typeof body.inviteToken === "string" ? body.inviteToken : "";
  const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
  return withTransaction(async (tx) => {
    const rows = invite
      ? await tx.query<TableRow>("select state from poker_tables where invite_token = $1 for update", [invite])
      : await tx.query<TableRow>("select state from poker_tables where code = $1 for update", [code]);
    const table = rows.rows[0]?.state;
    if (!table) throw httpError("No table for that code or link", 404);
    if (table.closed || table.phase === "ended") throw httpError("This table is closed", 410);
    const playerToken = token();
    const player = joinTable(table, String(body.name ?? ""), playerToken);
    markPresence(table, player.id, Date.now());
    await saveTable(tx, table);
    return { inviteToken: table.inviteToken, playerToken, code: table.code };
  });
}

export async function playMessage(body: Record<string, unknown>) {
  const invite = String(body.inviteToken ?? "");
  const playerToken = String(body.playerToken ?? "");
  const hostToken = typeof body.hostToken === "string" ? body.hostToken : "";
  return withTransaction(async (tx) => {
    const table = await loadByInvite(tx, invite);
    const player = playerByToken(table, playerToken);
    if (!player || player.removed) throw httpError("This seat is no longer at the table", 403);
    const now = Date.now();
    const isHost = hostToken !== "" && hostToken === table.hostToken;
    const type = String(body.type ?? "");

    if (type !== "sync" && type !== "hello") {
      if (table.closed || table.phase === "ended") throw httpError("This table is closed", 410);
      if (type === "action") {
        applyAction(table, player.id, body.action as Action);
      } else if (type === "rebuy") {
        rebuy(table, player.id);
      } else if (type === "sitOut") {
        setSittingOut(table, player.id, Boolean(body.sittingOut));
      } else if (type === "host") {
        if (!isHost) throw httpError("Only the host can do that", 403);
        const command = String(body.command ?? "");
        if (command === "start") startSession(table, randomInt);
        else if (command === "pause") pauseTable(table);
        else if (command === "resume") resumeTable(table);
        else if (command === "end") endSession(table);
        else if (command === "remove") removePlayer(table, String(body.playerId ?? ""));
        else if (command === "settings") {
          updateSettings(table, {
            chipsPerDollar: body.chipsPerDollar === undefined ? undefined : Number(body.chipsPerDollar),
            startingStack: body.startingStack === undefined ? undefined : Number(body.startingStack),
            smallBlind: body.smallBlind === undefined ? undefined : Number(body.smallBlind),
            bigBlind: body.bigBlind === undefined ? undefined : Number(body.bigBlind),
          });
        } else if (command === "blinds") {
          updateBlinds(table, Number(body.smallBlind), Number(body.bigBlind));
        } else throw httpError("Unknown host command", 400);
      } else {
        throw httpError("Unknown message", 400);
      }
    }

    advance(table, now);
    markPresence(table, player.id, now);
    await saveTable(tx, table);
    return {
      host: isHost,
      state: viewFor(table, player.id),
    };
  });
}
