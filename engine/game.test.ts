import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseCard } from "./cards.ts";
import { bestHand, compareScore, scoreFive } from "./hand.ts";
import { defaultBlinds, defaultStack, formatChips, settleSession } from "./money.ts";
import {
  applyAction,
  buildPots,
  createTable,
  joinTable,
  legalActions,
  startSession,
  timeoutAction,
  viewFor,
  type Table,
} from "./game.ts";

function tableWithGuest(): Table {
  const table = createTable({
    name: "Friday",
    hostName: "Regy",
    buyInDollars: 20,
    code: "ABC123",
    inviteToken: "invite",
    hostToken: "host",
    playerToken: "host-player",
    now: 1,
  });
  joinTable(table, "Sam", "guest", 2);
  return table;
}

const zero = () => 0;

describe("hand ranking", () => {
  it("ranks a wheel below a six-high straight", () => {
    const wheel = scoreFive(["As", "2h", "3d", "4c", "5s"].map(parseCard));
    const six = scoreFive(["2s", "3h", "4d", "5c", "6s"].map(parseCard));
    assert.equal(wheel.kickers[0], 5);
    assert.ok(compareScore(six, wheel) > 0);
  });

  it("picks the best five from seven cards", () => {
    const score = bestHand(["Ah", "Kh", "Qh", "Jh", "Th", "2c", "3d"].map(parseCard));
    assert.equal(score.name, "Royal flush");
  });
});

describe("buy-in amounts", () => {
  it("puts the buy-in on the table in dollars", () => {
    assert.equal(defaultStack(5000, 100), 5000);
    assert.equal(formatChips(5000, 100), "$50.00");
    assert.deepEqual(defaultBlinds(5000, 100), { smallBlind: 25, bigBlind: 50 });
    assert.equal(formatChips(25, 100), "$0.25");
    assert.equal(formatChips(50, 100), "$0.50");
  });
});

describe("settlement", () => {
  it("balances payments to the cent", () => {
    const { rows, payments } = settleSession(
      [
        { id: "a", name: "A", chips: 2500, dollarsInCents: 2000, buyInCount: 1 },
        { id: "b", name: "B", chips: 1500, dollarsInCents: 2000, buyInCount: 1 },
      ],
      100,
    );
    assert.equal(rows.reduce((sum, row) => sum + row.netCents, 0), 0);
    assert.equal(rows.reduce((sum, row) => sum + row.cashCents, 0), 4000);
    assert.equal(payments.length, 1);
    assert.equal(payments[0].cents, 500);
    assert.equal(payments[0].fromName, "B");
    assert.equal(payments[0].toName, "A");
  });
});

describe("holdem hand", () => {
  it("uses heads-up blinds and lets the button act first", () => {
    const table = tableWithGuest();
    startSession(table, zero, 10);
    const button = table.players.find((player) => player.seat === table.buttonSeat)!;
    const other = table.players.find((player) => player.id !== button.id)!;
    assert.equal(button.streetBet, table.smallBlind);
    assert.equal(other.streetBet, table.bigBlind);
    assert.equal(table.toActId, button.id);
    assert.equal(button.hole.length, 2);
    assert.equal(other.hole.length, 2);
  });

  it("hides the other player's hole cards", () => {
    const table = tableWithGuest();
    startSession(table, zero, 10);
    const host = table.players[0];
    const guest = table.players[1];
    const view = viewFor(table, host.id);
    const seenGuest = view.players.find((player) => player.id === guest.id)!;
    assert.deepEqual(seenGuest.hole, [null, null]);
    assert.equal(view.you?.hole.length, 2);
    assert.equal(typeof view.you?.hole[0], "object");
  });

  it("awards the pot when the other player folds and conserves chips", () => {
    const table = tableWithGuest();
    const before = table.players.reduce((sum, player) => sum + player.chips, 0);
    startSession(table, zero, 10);
    const actor = table.toActId!;
    applyAction(table, actor, { type: "fold" }, 20);
    assert.equal(table.phase, "between");
    const after = table.players.reduce((sum, player) => sum + player.chips, 0);
    assert.equal(after, before);
    const winner = table.result!.pots[0].winners[0];
    assert.equal(table.result!.shown.length, 0);
    assert.ok(winner.amount > 0);
  });

  it("checks when the timer expires and checking is free", () => {
    const table = tableWithGuest();
    startSession(table, zero, 10);
    const button = table.players.find((player) => player.id === table.toActId)!;
    applyAction(table, button.id, { type: "call" }, 11);
    const big = table.players.find((player) => player.id === table.toActId)!;
    assert.equal(legalActions(table, big.id)?.check, true);
    timeoutAction(table, (table.actionDeadline ?? 0) + 1);
    assert.equal(table.street, "flop");
    assert.equal(table.community.length, 3);
  });

  it("builds a side pot the short stack cannot win", () => {
    const table = tableWithGuest();
    joinTable(table, "Lee", "lee", 3);
    const [a, b, c] = table.players;
    a.committed = 100;
    b.committed = 300;
    c.committed = 300;
    a.inHand = true;
    b.inHand = true;
    c.inHand = true;
    a.folded = false;
    b.folded = false;
    c.folded = false;
    const pots = buildPots(table);
    assert.equal(pots.length, 2);
    assert.equal(pots[0].amount, 300);
    assert.deepEqual(pots[0].eligibleIds.sort(), [a.id, b.id, c.id].sort());
    assert.equal(pots[1].amount, 400);
    assert.deepEqual(pots[1].eligibleIds.sort(), [b.id, c.id].sort());
  });

  it("requires a full raise", () => {
    const table = tableWithGuest();
    startSession(table, zero, 10);
    const actor = table.toActId!;
    assert.throws(() => applyAction(table, actor, { type: "raise", to: table.bigBlind + 1 }, 12));
    const legal = legalActions(table, actor)!;
    applyAction(table, actor, { type: "raise", to: legal.minTo }, 13);
    assert.equal(table.currentBet, legal.minTo);
  });
});
