import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { WebSocketServer, type WebSocket } from "ws";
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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const dataDir = path.join(root, "data");
const dataFile = path.join(dataDir, "tables.json");
const port = Number(process.env.PORT || 3000);

const tables = new Map<string, Table>();
const byInvite = new Map<string, string>();
const byCode = new Map<string, string>();

type Client = {
  socket: WebSocket;
  tableId: string;
  playerId: string;
};

const clients = new Set<Client>();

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
  if (byCode.has(code)) return tableCode();
  return code;
}

function indexTable(table: Table) {
  tables.set(table.id, table);
  byInvite.set(table.inviteToken, table.id);
  byCode.set(table.code, table.id);
}

function save() {
  fs.mkdirSync(dataDir, { recursive: true });
  const payload = [...tables.values()];
  fs.writeFileSync(dataFile, JSON.stringify(payload));
}

function load() {
  if (!fs.existsSync(dataFile)) return;
  const payload = JSON.parse(fs.readFileSync(dataFile, "utf8")) as Table[];
  for (const table of payload) indexTable(table);
}

function send(socket: WebSocket, message: unknown) {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

function broadcast(table: Table) {
  for (const client of clients) {
    if (client.tableId !== table.id) continue;
    send(client.socket, { type: "state", state: viewFor(table, client.playerId) });
  }
}

function touch(table: Table) {
  save();
  broadcast(table);
}

function tableByInvite(invite: string): Table | undefined {
  const id = byInvite.get(invite);
  return id ? tables.get(id) : undefined;
}

function publicLobby(table: Table) {
  return {
    name: table.name,
    code: table.code,
    closed: table.closed || table.phase === "ended",
    buyInCents: table.buyInCents,
    seatsTaken: table.players.filter((player) => !player.removed).length,
    phase: table.phase,
  };
}

load();

const app = express();
app.use(express.json({ limit: "32kb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/api/tables", (req, res) => {
  try {
    const body = req.body ?? {};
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
    });
    indexTable(table);
    save();
    const host = table.players[0];
    res.json({
      inviteToken: table.inviteToken,
      code: table.code,
      hostToken: table.hostToken,
      playerToken: host.token,
    });
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Could not create table" });
  }
});

app.get("/api/tables/:invite", (req, res) => {
  const table = tableByInvite(req.params.invite);
  if (!table) {
    res.status(404).json({ error: "No table for that link" });
    return;
  }
  res.json(publicLobby(table));
});

app.post("/api/join", (req, res) => {
  try {
    const body = req.body ?? {};
    const invite = typeof body.inviteToken === "string" ? body.inviteToken : "";
    const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
    const table = invite ? tableByInvite(invite) : tables.get(byCode.get(code) ?? "");
    if (!table) {
      res.status(404).json({ error: "No table for that code or link" });
      return;
    }
    if (table.closed || table.phase === "ended") {
      res.status(410).json({ error: "This table is closed" });
      return;
    }
    const playerToken = token();
    joinTable(table, String(body.name ?? ""), playerToken);
    touch(table);
    res.json({ inviteToken: table.inviteToken, playerToken, code: table.code });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not join";
    const status = message.includes("closed") ? 410 : 400;
    res.status(status).json({ error: message });
  }
});

const dist = path.join(root, "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get("/{*path}", (req, res, next) => {
    if (req.path.startsWith("/api") || req.path.startsWith("/ws")) {
      next();
      return;
    }
    res.sendFile(path.join(dist, "index.html"));
  });
}

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: "/ws" });

wss.on("connection", (socket) => {
  let client: Client | null = null;

  socket.on("message", (raw) => {
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(String(raw)) as Record<string, unknown>;
    } catch {
      send(socket, { type: "error", error: "Bad message" });
      return;
    }

    try {
      if (message.type === "hello") {
        const invite = String(message.inviteToken ?? "");
        const playerToken = String(message.playerToken ?? "");
        const table = tableByInvite(invite);
        if (!table) throw new Error("No table for that link");
        const player = playerByToken(table, playerToken);
        if (!player || player.removed) throw new Error("This seat is no longer at the table");
        player.connected = true;
        client = { socket, tableId: table.id, playerId: player.id };
        clients.add(client);
        send(socket, {
          type: "welcome",
          host: message.hostToken === table.hostToken,
          state: viewFor(table, player.id),
        });
        broadcast(table);
        return;
      }

      if (!client) throw new Error("Join the table first");
      const table = tables.get(client.tableId);
      if (!table) throw new Error("Table missing");
      const player = table.players.find((item) => item.id === client!.playerId);
      if (!player || player.removed) throw new Error("You are not at this table");
      const isHost = message.hostToken === table.hostToken;

      if (message.type === "action") {
        applyAction(table, player.id, message.action as Action);
      } else if (message.type === "rebuy") {
        rebuy(table, player.id);
      } else if (message.type === "sitOut") {
        setSittingOut(table, player.id, Boolean(message.sittingOut));
      } else if (message.type === "host") {
        if (!isHost) throw new Error("Only the host can do that");
        const command = String(message.command ?? "");
        if (command === "start") startSession(table, randomInt);
        else if (command === "pause") pauseTable(table);
        else if (command === "resume") resumeTable(table);
        else if (command === "end") endSession(table);
        else if (command === "remove") removePlayer(table, String(message.playerId ?? ""));
        else if (command === "settings") {
          updateSettings(table, {
            chipsPerDollar: message.chipsPerDollar === undefined ? undefined : Number(message.chipsPerDollar),
            startingStack: message.startingStack === undefined ? undefined : Number(message.startingStack),
            smallBlind: message.smallBlind === undefined ? undefined : Number(message.smallBlind),
            bigBlind: message.bigBlind === undefined ? undefined : Number(message.bigBlind),
          });
        } else if (command === "blinds") {
          updateBlinds(table, Number(message.smallBlind), Number(message.bigBlind));
        } else throw new Error("Unknown host command");
      } else {
        throw new Error("Unknown message");
      }
      touch(table);
    } catch (error) {
      send(socket, { type: "error", error: error instanceof Error ? error.message : "Could not do that" });
    }
  });

  socket.on("close", () => {
    if (!client) return;
    clients.delete(client);
    const table = tables.get(client.tableId);
    const player = table?.players.find((item) => item.id === client?.playerId);
    if (table && player) {
      const stillHere = [...clients].some((item) => item.tableId === table.id && item.playerId === player.id);
      if (!stillHere) player.connected = false;
      save();
      broadcast(table);
    }
  });
});

setInterval(() => {
  const now = Date.now();
  for (const table of tables.values()) {
    if (table.closed) continue;
    const before = `${table.phase}:${table.toActId}:${table.handNumber}:${table.street}:${table.players.map((player) => player.chips).join(",")}`;
    timeoutAction(table, now);
    maybeStartNextHand(table, randomInt, now);
    const after = `${table.phase}:${table.toActId}:${table.handNumber}:${table.street}:${table.players.map((player) => player.chips).join(",")}`;
    if (before !== after) touch(table);
  }
}, 250);

server.listen(port, "0.0.0.0", () => {
  console.log(`Suits listening on ${port}`);
});
