import { freshDeck, shuffle, type Card } from "./cards.ts";
import { bestHand, compareScore, type HandScore } from "./hand.ts";
import { defaultBlinds, defaultStack, dollarsToCents, formatChips, settleSession, type Payment, type SettleRow } from "./money.ts";

export const SEAT_COUNT = 6;
export const ACTION_MS = 30_000;
export const NEXT_HAND_MS = 8_000;

export type Phase = "lobby" | "hand" | "between" | "ended";
export type Street = "preflop" | "flop" | "turn" | "river" | "showdown";

export type LedgerEntry = {
  id: string;
  playerId: string;
  name: string;
  kind: "buyin" | "rebuy";
  dollarsCents: number;
  chips: number;
  at: number;
};

export type Player = {
  id: string;
  token: string;
  name: string;
  seat: number;
  chips: number;
  sittingOut: boolean;
  removed: boolean;
  connected: boolean;
  hole: Card[];
  folded: boolean;
  allIn: boolean;
  streetBet: number;
  committed: number;
  inHand: boolean;
  hasActed: boolean;
  actedAtBet: number;
  showed: boolean;
};

export type Pot = {
  amount: number;
  eligibleIds: string[];
};

export type WinnerShare = {
  playerId: string;
  name: string;
  amount: number;
  handName: string | null;
};

export type HandResult = {
  handNumber: number;
  pots: { amount: number; winners: WinnerShare[] }[];
  board: Card[];
  shown: { playerId: string; name: string; cards: Card[]; handName: string }[];
};

export type Table = {
  id: string;
  code: string;
  inviteToken: string;
  hostToken: string;
  hostPlayerId: string;
  name: string;
  buyInCents: number;
  chipsPerDollar: number;
  startingStack: number;
  smallBlind: number;
  bigBlind: number;
  phase: Phase;
  paused: boolean;
  handNumber: number;
  buttonSeat: number | null;
  players: Player[];
  community: Card[];
  deck: Card[];
  street: Street | null;
  currentBet: number;
  minRaise: number;
  lastFullRaiseBet: number;
  toActId: string | null;
  actionDeadline: number | null;
  result: HandResult | null;
  ledger: LedgerEntry[];
  log: string[];
  nextHandAt: number | null;
  closed: boolean;
  settingsLocked: boolean;
  createdAt: number;
};

export type LegalActions = {
  fold: boolean;
  check: boolean;
  callAmount: number;
  canRaise: boolean;
  minTo: number;
  maxTo: number;
  label: "bet" | "raise";
};

export type RandomInt = (max: number) => number;

function id(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function seated(table: Table): Player[] {
  return table.players.filter((player) => !player.removed);
}

export function findPlayer(table: Table, playerId: string): Player | undefined {
  return table.players.find((player) => player.id === playerId);
}

export function playerByToken(table: Table, token: string): Player | undefined {
  return table.players.find((player) => player.token === token);
}

function log(table: Table, line: string) {
  table.log.push(line);
  if (table.log.length > 40) table.log.splice(0, table.log.length - 40);
}

function eligibleForHand(player: Player): boolean {
  return !player.removed && !player.sittingOut && player.chips > 0;
}

function inHandPlayers(table: Table): Player[] {
  return table.players.filter((player) => player.inHand && !player.folded);
}

function canAct(player: Player): boolean {
  return player.inHand && !player.folded && !player.allIn && player.chips > 0;
}

function seatOrder(fromSeat: number): number[] {
  const seats: number[] = [];
  for (let step = 1; step <= SEAT_COUNT; step += 1) {
    seats.push((fromSeat + step) % SEAT_COUNT);
  }
  return seats;
}

function nextPlayer(table: Table, fromSeat: number, predicate: (player: Player) => boolean): Player | null {
  for (const seat of seatOrder(fromSeat)) {
    const player = table.players.find((item) => item.seat === seat && predicate(item));
    if (player) return player;
  }
  return null;
}

function potTotal(table: Table): number {
  return table.players.reduce((sum, player) => sum + player.committed, 0);
}

export function createTable(input: {
  name: string;
  hostName: string;
  buyInDollars: number;
  chipsPerDollar?: number;
  startingStack?: number;
  smallBlind?: number;
  bigBlind?: number;
  code: string;
  inviteToken: string;
  hostToken: string;
  playerToken: string;
  now?: number;
}): Table {
  const buyInCents = dollarsToCents(input.buyInDollars);
  if (!Number.isFinite(buyInCents) || buyInCents <= 0) throw new Error("Buy-in must be greater than zero");
  const chipsPerDollar = input.chipsPerDollar ?? 100;
  if (!Number.isInteger(chipsPerDollar) || chipsPerDollar <= 0) throw new Error("Chips per dollar must be a positive whole number");
  const startingStack = input.startingStack ?? defaultStack(buyInCents, chipsPerDollar);
  const blinds = defaultBlinds(buyInCents, chipsPerDollar);
  const bigBlind = input.bigBlind ?? blinds.bigBlind;
  const smallBlind = input.smallBlind ?? blinds.smallBlind;
  assertSettings(startingStack, smallBlind, bigBlind, chipsPerDollar);

  const now = input.now ?? Date.now();
  const host: Player = blankPlayer({
    id: id("p"),
    token: input.playerToken,
    name: cleanName(input.hostName),
    seat: 0,
  });
  const table: Table = {
    id: id("t"),
    code: input.code,
    inviteToken: input.inviteToken,
    hostToken: input.hostToken,
    hostPlayerId: host.id,
    name: cleanTableName(input.name),
    buyInCents,
    chipsPerDollar,
    startingStack,
    smallBlind,
    bigBlind,
    phase: "lobby",
    paused: false,
    handNumber: 0,
    buttonSeat: null,
    players: [host],
    community: [],
    deck: [],
    street: null,
    currentBet: 0,
    minRaise: bigBlind,
    lastFullRaiseBet: 0,
    toActId: null,
    actionDeadline: null,
    result: null,
    ledger: [],
    log: [],
    nextHandAt: null,
    closed: false,
    settingsLocked: false,
    createdAt: now,
  };
  recordBuyIn(table, host, "buyin", now);
  log(table, `${host.name} opened the table`);
  return table;
}

function blankPlayer(input: { id: string; token: string; name: string; seat: number }): Player {
  return {
    id: input.id,
    token: input.token,
    name: input.name,
    seat: input.seat,
    chips: 0,
    sittingOut: false,
    removed: false,
    connected: false,
    hole: [],
    folded: false,
    allIn: false,
    streetBet: 0,
    committed: 0,
    inHand: false,
    hasActed: false,
    actedAtBet: 0,
    showed: false,
  };
}

export function cleanName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (trimmed.length < 1 || trimmed.length > 20) throw new Error("Display name must be 1 to 20 characters");
  return trimmed;
}

function cleanTableName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (trimmed.length < 1 || trimmed.length > 32) throw new Error("Table name must be 1 to 32 characters");
  return trimmed;
}

function assertSettings(startingStack: number, smallBlind: number, bigBlind: number, chipsPerDollar: number) {
  if (!Number.isInteger(startingStack) || startingStack < 2) throw new Error("Starting stack must be a whole number of at least 2 chips");
  if (!Number.isInteger(bigBlind) || bigBlind < 2) throw new Error("Big blind must be a whole number of at least 2 chips");
  if (!Number.isInteger(smallBlind) || smallBlind < 1 || smallBlind > bigBlind) {
    throw new Error("Small blind must be a whole number from 1 up to the big blind");
  }
  if (!Number.isInteger(chipsPerDollar) || chipsPerDollar < 1) throw new Error("Chips per dollar must be a positive whole number");
  if (bigBlind > startingStack) throw new Error("Big blind cannot be larger than the starting stack");
}

function recordBuyIn(table: Table, player: Player, kind: "buyin" | "rebuy", now: number) {
  player.chips += table.startingStack;
  table.ledger.push({
    id: id("l"),
    playerId: player.id,
    name: player.name,
    kind,
    dollarsCents: table.buyInCents,
    chips: table.startingStack,
    at: now,
  });
}

export function joinTable(table: Table, name: string, token: string, now = Date.now()): Player {
  if (table.closed || table.phase === "ended") throw new Error("This table is closed");
  const display = cleanName(name);
  if (seated(table).some((player) => player.name.toLowerCase() === display.toLowerCase())) {
    throw new Error("That name is already at the table");
  }
  const taken = new Set(seated(table).map((player) => player.seat));
  let seat = -1;
  for (let i = 0; i < SEAT_COUNT; i += 1) {
    if (!taken.has(i)) {
      seat = i;
      break;
    }
  }
  if (seat < 0) throw new Error("The table is full");
  const player = blankPlayer({ id: id("p"), token, name: display, seat });
  table.players.push(player);
  recordBuyIn(table, player, "buyin", now);
  log(table, `${player.name} sat down`);
  return player;
}

export function updateSettings(
  table: Table,
  patch: { chipsPerDollar?: number; startingStack?: number; smallBlind?: number; bigBlind?: number },
) {
  if (table.settingsLocked || table.phase !== "lobby") throw new Error("Chips and blinds lock when the first hand starts");
  const chipsPerDollar = patch.chipsPerDollar ?? table.chipsPerDollar;
  const startingStack = patch.startingStack ?? defaultStack(table.buyInCents, chipsPerDollar);
  const bigBlind = patch.bigBlind ?? table.bigBlind;
  const smallBlind = patch.smallBlind ?? Math.max(1, Math.floor(bigBlind / 2));
  assertSettings(startingStack, smallBlind, bigBlind, chipsPerDollar);
  table.chipsPerDollar = chipsPerDollar;
  table.startingStack = startingStack;
  table.bigBlind = bigBlind;
  table.smallBlind = smallBlind;
  for (const entry of table.ledger) entry.chips = startingStack;
  for (const player of table.players) {
    const count = table.ledger.filter((entry) => entry.playerId === player.id).length;
    player.chips = count * startingStack;
  }
  log(table, `Table set to ${formatChips(startingStack, chipsPerDollar)}, blinds ${formatChips(smallBlind, chipsPerDollar)}/${formatChips(bigBlind, chipsPerDollar)}`);
}

export function updateBlinds(table: Table, smallBlind: number, bigBlind: number) {
  if (table.phase === "hand") throw new Error("Blinds can change between hands");
  if (table.phase === "ended") throw new Error("This table is closed");
  assertSettings(table.startingStack, smallBlind, bigBlind, table.chipsPerDollar);
  table.smallBlind = smallBlind;
  table.bigBlind = bigBlind;
  log(table, `Blinds are now ${formatChips(smallBlind, table.chipsPerDollar)}/${formatChips(bigBlind, table.chipsPerDollar)}`);
}

export function rebuy(table: Table, playerId: string, now = Date.now()) {
  if (table.phase === "hand") throw new Error("Rebuy between hands");
  if (table.phase === "ended" || table.closed) throw new Error("This table is closed");
  const player = findPlayer(table, playerId);
  if (!player || player.removed) throw new Error("You are not at this table");
  recordBuyIn(table, player, "rebuy", now);
  player.sittingOut = false;
  log(table, `${player.name} rebought`);
}

export function setSittingOut(table: Table, playerId: string, sittingOut: boolean) {
  if (table.phase === "hand") throw new Error("Sit out between hands");
  if (table.phase === "ended") throw new Error("This table is closed");
  const player = findPlayer(table, playerId);
  if (!player || player.removed) throw new Error("You are not at this table");
  player.sittingOut = sittingOut;
  log(table, sittingOut ? `${player.name} is sitting out` : `${player.name} is back in`);
}

export function removePlayer(table: Table, playerId: string) {
  if (table.phase === "ended") throw new Error("This table is closed");
  const player = findPlayer(table, playerId);
  if (!player || player.removed) throw new Error("Player is not at the table");
  if (player.id === table.hostPlayerId) throw new Error("The host cannot be removed");
  if (table.phase === "hand" && player.inHand && !player.folded) {
    player.folded = true;
    log(table, `${player.name} folded`);
  }
  player.removed = true;
  player.sittingOut = true;
  player.connected = false;
  player.hole = [];
  log(table, `${player.name} was removed`);
  if (table.phase === "hand") advanceAfterRemoval(table);
}

function advanceAfterRemoval(table: Table) {
  const live = inHandPlayers(table);
  if (live.length <= 1) {
    returnUncalled(table);
    finishHand(table, false);
    return;
  }
  if (table.toActId && findPlayer(table, table.toActId)?.folded) {
    const current = findPlayer(table, table.toActId);
    progressAction(table, current?.seat ?? 0);
  }
}

export function startSession(table: Table, randomInt: RandomInt, now = Date.now()) {
  if (table.phase !== "lobby") throw new Error("The game has already started");
  if (table.players.filter(eligibleForHand).length < 2) throw new Error("Need at least 2 players with chips");
  table.settingsLocked = true;
  table.paused = false;
  beginHand(table, randomInt, now);
}

export function pauseTable(table: Table) {
  if (table.phase === "ended" || table.phase === "lobby") throw new Error("Nothing to pause");
  table.paused = true;
  table.nextHandAt = null;
  log(table, "Host paused the table");
}

export function resumeTable(table: Table, now = Date.now()) {
  if (table.phase === "ended") throw new Error("This table is closed");
  table.paused = false;
  if (table.phase === "between") table.nextHandAt = now + NEXT_HAND_MS;
  log(table, "Host resumed the table");
}

export function endSession(table: Table) {
  if (table.phase === "hand") throw new Error("End the session between hands");
  table.phase = "ended";
  table.closed = true;
  table.paused = false;
  table.toActId = null;
  table.actionDeadline = null;
  table.nextHandAt = null;
  log(table, "Host ended the session");
}

function dealCount(street: Street): number {
  if (street === "flop") return 3;
  if (street === "turn" || street === "river") return 1;
  return 0;
}

function beginHand(table: Table, randomInt: RandomInt, now: number) {
  const ready = table.players.filter(eligibleForHand).sort((a, b) => a.seat - b.seat);
  if (ready.length < 2) {
    table.phase = "between";
    table.nextHandAt = null;
    table.toActId = null;
    log(table, "Waiting for 2 players with chips");
    return;
  }

  table.handNumber += 1;
  table.phase = "hand";
  table.street = "preflop";
  table.community = [];
  table.result = null;
  table.nextHandAt = null;
  table.deck = shuffle(freshDeck(), randomInt);
  table.currentBet = 0;
  table.minRaise = table.bigBlind;
  table.lastFullRaiseBet = 0;

  for (const player of table.players) {
    player.hole = [];
    player.folded = false;
    player.allIn = false;
    player.streetBet = 0;
    player.committed = 0;
    player.inHand = eligibleForHand(player);
    player.hasActed = false;
    player.actedAtBet = 0;
    player.showed = false;
  }

  if (table.buttonSeat === null) {
    table.buttonSeat = ready[0].seat;
  } else {
    const next = nextPlayer(table, table.buttonSeat, eligibleForHand);
    table.buttonSeat = next ? next.seat : ready[0].seat;
  }

  const headsUp = ready.length === 2;
  const button = table.players.find((player) => player.seat === table.buttonSeat && player.inHand);
  if (!button) throw new Error("Button seat is empty");
  const small = headsUp ? button : nextPlayer(table, button.seat, (player) => player.inHand);
  const big = small ? nextPlayer(table, small.seat, (player) => player.inHand) : null;
  if (!small || !big) throw new Error("Could not post blinds");

  postBlind(table, small, table.smallBlind);
  postBlind(table, big, table.bigBlind);
  table.currentBet = Math.max(small.streetBet, big.streetBet);
  table.lastFullRaiseBet = big.streetBet >= table.bigBlind ? table.currentBet : 0;
  table.minRaise = table.bigBlind;

  let dealFrom = button.seat;
  for (let round = 0; round < 2; round += 1) {
    let cursor = dealFrom;
    for (let n = 0; n < ready.length; n += 1) {
      const player = nextPlayer(table, cursor, (item) => item.inHand);
      if (!player) break;
      player.hole.push(table.deck.pop()!);
      cursor = player.seat;
    }
  }

  const first = headsUp ? button : nextPlayer(table, big.seat, (player) => player.inHand);
  log(table, `Hand ${table.handNumber}. Blinds ${formatChips(table.smallBlind, table.chipsPerDollar)}/${formatChips(table.bigBlind, table.chipsPerDollar)}`);
  setActor(table, first, now);
  if (!table.toActId) runOutAndShow(table);
}

function postBlind(table: Table, player: Player, amount: number) {
  const paid = Math.min(player.chips, amount);
  player.chips -= paid;
  player.streetBet += paid;
  player.committed += paid;
  if (player.chips === 0) player.allIn = true;
  log(table, `${player.name} posts ${formatChips(paid, table.chipsPerDollar)}`);
}

function setActor(table: Table, player: Player | null, now: number) {
  if (!player || !canAct(player)) {
    table.toActId = null;
    table.actionDeadline = null;
    return;
  }
  table.toActId = player.id;
  table.actionDeadline = now + ACTION_MS;
}

function needsAction(table: Table, player: Player): boolean {
  if (!canAct(player)) return false;
  if (player.streetBet < table.currentBet) return true;
  if (!player.hasActed) return true;
  return false;
}

function bettingClosed(table: Table): boolean {
  const live = inHandPlayers(table);
  if (live.length <= 1) return true;
  return !table.players.some((player) => needsAction(table, player));
}

export function legalActions(table: Table, playerId: string): LegalActions | null {
  if (table.phase !== "hand" || table.toActId !== playerId) return null;
  const player = findPlayer(table, playerId);
  if (!player || !canAct(player)) return null;
  const toCall = Math.max(0, table.currentBet - player.streetBet);
  const callAmount = Math.min(player.chips, toCall);
  const maxTo = player.streetBet + player.chips;
  const label: "bet" | "raise" = table.currentBet === 0 ? "bet" : "raise";
  let minTo = table.currentBet === 0 ? table.bigBlind : table.currentBet + table.minRaise;
  if (minTo > maxTo) minTo = maxTo;
  const reopened = !player.hasActed || player.actedAtBet < table.lastFullRaiseBet;
  const canRaise = reopened && maxTo > table.currentBet;
  return {
    fold: true,
    check: toCall === 0,
    callAmount: toCall > 0 ? callAmount : 0,
    canRaise,
    minTo: Math.min(minTo, maxTo),
    maxTo,
    label,
  };
}

export type Action =
  | { type: "fold" }
  | { type: "check" }
  | { type: "call" }
  | { type: "raise"; to: number }
  | { type: "allin" };

export function applyAction(table: Table, playerId: string, action: Action, now = Date.now()) {
  if (table.phase !== "hand" || table.street === "showdown") throw new Error("No hand in progress");
  if (table.toActId !== playerId) throw new Error("It is not your turn");
  const player = findPlayer(table, playerId);
  if (!player) throw new Error("You are not at this table");
  const legal = legalActions(table, playerId);
  if (!legal) throw new Error("You cannot act");

  if (action.type === "fold") {
    if (!legal.fold && !legal.check) throw new Error("Cannot fold");
    // Folding is always allowed on your turn, including when a check is free.
    player.folded = true;
    player.hasActed = true;
    player.actedAtBet = table.currentBet;
    log(table, `${player.name} folds`);
  } else if (action.type === "check") {
    if (!legal.check) throw new Error("Cannot check");
    player.hasActed = true;
    player.actedAtBet = table.currentBet;
    log(table, `${player.name} checks`);
  } else if (action.type === "call") {
    if (legal.callAmount <= 0) throw new Error("Nothing to call");
    putChips(player, legal.callAmount);
    player.hasActed = true;
    player.actedAtBet = table.currentBet;
    log(table, player.allIn ? `${player.name} calls all-in ${formatChips(legal.callAmount, table.chipsPerDollar)}` : `${player.name} calls ${formatChips(legal.callAmount, table.chipsPerDollar)}`);
  } else if (action.type === "allin") {
    const to = player.streetBet + player.chips;
    applyRaiseOrCallAllIn(table, player, to, legal);
  } else if (action.type === "raise") {
    if (!legal.canRaise) throw new Error("You cannot raise");
    const to = Math.round(action.to);
    if (!Number.isInteger(to)) throw new Error("Raise must be a whole number of chips");
    if (to < legal.minTo || to > legal.maxTo) throw new Error(`Raise to between ${legal.minTo} and ${legal.maxTo}`);
    applyRaiseTo(table, player, to);
  } else {
    throw new Error("Unknown action");
  }

  progressAction(table, player.seat, now);
}

function applyRaiseOrCallAllIn(table: Table, player: Player, to: number, legal: LegalActions) {
  if (to <= table.currentBet) {
    const amount = to - player.streetBet;
    if (amount <= 0) throw new Error("Cannot go all-in");
    putChips(player, amount);
    player.hasActed = true;
    player.actedAtBet = table.currentBet;
    log(table, `${player.name} is all-in for ${formatChips(player.streetBet, table.chipsPerDollar)}`);
    return;
  }
  if (!legal.canRaise && to > table.currentBet) {
    // Short call already handled. A raise that is not allowed cannot sneak through as all-in.
    throw new Error("You cannot raise");
  }
  applyRaiseTo(table, player, to);
}

function applyRaiseTo(table: Table, player: Player, to: number) {
  const previous = table.currentBet;
  const added = to - player.streetBet;
  if (added <= 0) throw new Error("Raise must add chips");
  putChips(player, added);
  table.currentBet = player.streetBet;
  const raiseSize = table.currentBet - previous;
  // A full raise reopens the betting. An all-in for less does not.
  const openingFull = previous === 0 && table.currentBet >= table.minRaise;
  const raiseFull = previous > 0 && raiseSize >= table.minRaise;
  if (openingFull || raiseFull) {
    table.minRaise = previous === 0 ? Math.max(table.bigBlind, table.currentBet) : raiseSize;
    table.lastFullRaiseBet = table.currentBet;
  }
  player.hasActed = true;
  player.actedAtBet = table.currentBet;
  const verb = previous === 0 ? "bets" : "raises to";
  log(table, `${player.name} ${verb} ${formatChips(table.currentBet, table.chipsPerDollar)}${player.allIn ? " and is all-in" : ""}`);
}

function putChips(player: Player, amount: number) {
  if (amount > player.chips) throw new Error("Not enough chips");
  player.chips -= amount;
  player.streetBet += amount;
  player.committed += amount;
  if (player.chips === 0) player.allIn = true;
}

function progressAction(table: Table, fromSeat: number, now = Date.now()) {
  if (inHandPlayers(table).length <= 1) {
    returnUncalled(table);
    finishHand(table, false, now);
    return;
  }
  if (bettingClosed(table)) {
    returnUncalled(table);
    nextStreet(table, now);
    return;
  }
  const next = nextPlayer(table, fromSeat, (player) => needsAction(table, player));
  setActor(table, next, now);
  if (!table.toActId) nextStreet(table, now);
}

function nextStreet(table: Table, now: number) {
  for (const player of table.players) {
    player.streetBet = 0;
    player.hasActed = false;
    player.actedAtBet = 0;
  }
  table.currentBet = 0;
  table.minRaise = table.bigBlind;
  table.lastFullRaiseBet = 0;

  const live = inHandPlayers(table);
  if (live.length <= 1) {
    returnUncalled(table);
    finishHand(table, false, now);
    return;
  }

  const actors = live.filter((player) => canAct(player));
  const order: Street[] = ["preflop", "flop", "turn", "river", "showdown"];
  const index = order.indexOf(table.street ?? "preflop");
  let street = order[Math.min(index + 1, order.length - 1)];

  const dealStreet = (next: Street) => {
    if (next === "flop" || next === "turn" || next === "river") {
      table.deck.pop();
      for (let i = 0; i < dealCount(next); i += 1) table.community.push(table.deck.pop()!);
    }
  };

  if (actors.length <= 1) {
    while (street !== "showdown") {
      dealStreet(street);
      table.street = street;
      const nextIndex = order.indexOf(street) + 1;
      street = order[nextIndex];
    }
    table.street = "showdown";
    finishHand(table, true, now);
    return;
  }

  if (street === "showdown") {
    table.street = "showdown";
    finishHand(table, true, now);
    return;
  }

  dealStreet(street);
  table.street = street;
  log(table, street === "flop" ? "Flop" : street === "turn" ? "Turn" : "River");
  const buttonSeat = table.buttonSeat ?? 0;
  const first = nextPlayer(table, buttonSeat, (player) => needsAction(table, player));
  setActor(table, first, now);
  if (!table.toActId) nextStreet(table, now);
}

function runOutAndShow(table: Table) {
  nextStreet(table, Date.now());
}

export function buildPots(table: Table): Pot[] {
  const contributors = table.players.filter((player) => player.committed > 0);
  const levels = [...new Set(contributors.map((player) => player.committed))].sort((a, b) => a - b);
  const pots: Pot[] = [];
  let prev = 0;
  for (const level of levels) {
    let amount = 0;
    for (const player of contributors) {
      const slice = Math.min(player.committed, level) - Math.min(player.committed, prev);
      if (slice > 0) amount += slice;
    }
    const eligibleIds = table.players
      .filter((player) => player.inHand && !player.folded && player.committed >= level)
      .map((player) => player.id);
    if (amount > 0) pots.push({ amount, eligibleIds });
    prev = level;
  }
  return pots;
}

function leftOfButton(table: Table, player: Player): number {
  const button = table.buttonSeat ?? 0;
  return (player.seat - button + SEAT_COUNT) % SEAT_COUNT || SEAT_COUNT;
}

function returnUncalled(table: Table) {
  const highest = Math.max(0, ...table.players.map((player) => player.committed));
  const leaders = table.players.filter((player) => player.committed === highest && highest > 0);
  if (leaders.length !== 1) return;
  const second = Math.max(0, ...table.players.filter((player) => player.id !== leaders[0].id).map((player) => player.committed));
  const refund = highest - second;
  if (refund <= 0) return;
  const player = leaders[0];
  player.chips += refund;
  player.committed -= refund;
  player.streetBet = Math.max(0, player.streetBet - refund);
  if (player.chips > 0) player.allIn = false;
  log(table, `${player.name} takes back ${formatChips(refund, table.chipsPerDollar)} uncalled`);
}

function finishHand(table: Table, showdown: boolean, now = Date.now()) {
  const pots = buildPots(table);
  const resultPots: HandResult["pots"] = [];
  const shown: HandResult["shown"] = [];

  if (showdown) {
    for (const player of inHandPlayers(table)) {
      const score = bestHand([...player.hole, ...table.community]);
      player.showed = true;
      shown.push({ playerId: player.id, name: player.name, cards: player.hole.slice(), handName: score.name });
    }
  }

  for (const pot of pots) {
    const eligible = pot.eligibleIds
      .map((playerId) => findPlayer(table, playerId))
      .filter((player): player is Player => Boolean(player));
    if (eligible.length === 0) {
      // Nobody left who can win this slice. Give it back to whoever put the chips in at this level.
      continue;
    }
    let winners = eligible;
    let scores = new Map<string, HandScore>();
    if (showdown && eligible.length > 1) {
      for (const player of eligible) scores.set(player.id, bestHand([...player.hole, ...table.community]));
      let best = scores.get(eligible[0].id)!;
      for (const player of eligible) {
        const score = scores.get(player.id)!;
        if (compareScore(score, best) > 0) best = score;
      }
      winners = eligible.filter((player) => compareScore(scores.get(player.id)!, best) === 0);
    }
    winners = winners.slice().sort((a, b) => leftOfButton(table, a) - leftOfButton(table, b));
    const share = Math.floor(pot.amount / winners.length);
    let odd = pot.amount - share * winners.length;
    const awarded: WinnerShare[] = [];
    for (const winner of winners) {
      const extra = odd > 0 ? 1 : 0;
      if (odd > 0) odd -= 1;
      const amount = share + extra;
      winner.chips += amount;
      awarded.push({
        playerId: winner.id,
        name: winner.name,
        amount,
        handName: showdown ? bestHand([...winner.hole, ...table.community]).name : null,
      });
    }
    resultPots.push({ amount: pot.amount, winners: awarded });
    const names = awarded.map((winner) => `${winner.name} ${winner.amount}`).join(", ");
    log(table, `Pot ${formatChips(pot.amount, table.chipsPerDollar)}: ${names}`);
  }

  // Return any chips that were not awarded because a pot had no eligible winner.
  const awardedTotal = resultPots.reduce((sum, pot) => sum + pot.winners.reduce((inner, winner) => inner + winner.amount, 0), 0);
  const committedTotal = potTotal(table);
  if (awardedTotal !== committedTotal) {
    const live = inHandPlayers(table);
    if (live.length === 1) {
      live[0].chips += committedTotal - awardedTotal;
    }
  }

  for (const player of table.players) {
    player.committed = 0;
    player.streetBet = 0;
    player.inHand = false;
  }

  table.result = {
    handNumber: table.handNumber,
    pots: resultPots,
    board: table.community.slice(),
    shown,
  };
  table.phase = "between";
  table.street = null;
  table.toActId = null;
  table.actionDeadline = null;
  table.deck = [];
  table.nextHandAt = table.paused ? null : now + NEXT_HAND_MS;
}

export function timeoutAction(table: Table, now = Date.now()) {
  if (table.phase !== "hand" || !table.toActId || !table.actionDeadline) return;
  if (now < table.actionDeadline) return;
  const legal = legalActions(table, table.toActId);
  if (!legal) return;
  if (legal.check) applyAction(table, table.toActId, { type: "check" }, now);
  else applyAction(table, table.toActId, { type: "fold" }, now);
}

export function maybeStartNextHand(table: Table, randomInt: RandomInt, now = Date.now()) {
  if (table.closed || table.paused || table.phase !== "between") return;
  if (!table.nextHandAt || now < table.nextHandAt) return;
  if (table.players.filter(eligibleForHand).length < 2) {
    table.nextHandAt = null;
    return;
  }
  beginHand(table, randomInt, now);
}

export function settleTable(table: Table): { rows: SettleRow[]; payments: Payment[] } {
  const players = table.players
    .filter((player) => table.ledger.some((entry) => entry.playerId === player.id))
    .map((player) => {
      const entries = table.ledger.filter((entry) => entry.playerId === player.id);
      return {
        id: player.id,
        name: player.name,
        chips: player.chips,
        dollarsInCents: entries.reduce((sum, entry) => sum + entry.dollarsCents, 0),
        buyInCount: entries.length,
      };
    });
  return settleSession(players, table.chipsPerDollar);
}

export function viewFor(table: Table, viewerId: string | null) {
  const viewer = viewerId ? findPlayer(table, viewerId) : undefined;
  const showdown = Boolean(table.result?.shown.length);
  const players = table.players
    .filter((player) => !player.removed || table.phase === "ended")
    .map((player) => {
      const reveal = Boolean(viewer && player.id === viewer.id) || (showdown && player.showed) || (table.phase !== "hand" && player.showed);
      return {
        id: player.id,
        name: player.name,
        seat: player.seat,
        chips: player.chips,
        sittingOut: player.sittingOut,
        removed: player.removed,
        connected: player.connected,
        folded: player.folded,
        allIn: player.allIn,
        streetBet: player.streetBet,
        inHand: player.inHand,
        isHost: player.id === table.hostPlayerId,
        hole: reveal ? player.hole : player.hole.length > 0 && table.phase === "hand" ? player.hole.map(() => null) : [],
        handName: player.showed && table.result ? table.result.shown.find((item) => item.playerId === player.id)?.handName ?? null : null,
      };
    });

  const legal = viewer ? legalActions(table, viewer.id) : null;
  const settlement = table.phase === "ended" ? settleTable(table) : null;

  return {
    id: table.id,
    code: table.code,
    name: table.name,
    phase: table.phase,
    paused: table.paused,
    closed: table.closed,
    settingsLocked: table.settingsLocked,
    buyInCents: table.buyInCents,
    chipsPerDollar: table.chipsPerDollar,
    startingStack: table.startingStack,
    smallBlind: table.smallBlind,
    bigBlind: table.bigBlind,
    handNumber: table.handNumber,
    buttonSeat: table.buttonSeat,
    street: table.street,
    community: table.community,
    pot: table.phase === "hand" ? potTotal(table) : 0,
    currentBet: table.currentBet,
    toActId: table.toActId,
    actionDeadline: table.actionDeadline,
    nextHandAt: table.nextHandAt,
    players,
    you: viewer
      ? {
          id: viewer.id,
          name: viewer.name,
          seat: viewer.seat,
          chips: viewer.chips,
          sittingOut: viewer.sittingOut,
          removed: viewer.removed,
          isHost: viewer.id === table.hostPlayerId,
          hole: viewer.hole,
        }
      : null,
    legal,
    result: table.result,
    ledger: table.ledger,
    log: table.log,
    settlement,
    serverNow: Date.now(),
  };
}
