export function dollarsToCents(dollars: number): number {
  return Math.round(dollars * 100);
}

export function centsToDollars(cents: number): number {
  return cents / 100;
}

export function formatDollars(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toFixed(2)}`;
}

export function chipsToCents(chips: number, chipsPerDollar: number): number {
  return Math.round((chips * 100) / chipsPerDollar);
}

export function dollarsToChips(dollars: number, chipsPerDollar: number): number {
  return Math.round(dollars * chipsPerDollar);
}

export function formatChips(chips: number, chipsPerDollar: number): string {
  return formatDollars(chipsToCents(chips, chipsPerDollar));
}

export function defaultBlinds(buyInCents: number, chipsPerDollar = 100): { smallBlind: number; bigBlind: number } {
  const bigBlind = Math.max(2, Math.round((buyInCents / 100) * (chipsPerDollar / 100)));
  const smallBlind = Math.max(1, Math.floor(bigBlind / 2));
  return { smallBlind, bigBlind };
}

export function defaultStack(buyInCents: number, chipsPerDollar: number): number {
  return Math.max(1, Math.round((buyInCents / 100) * chipsPerDollar));
}

export type SettlePlayer = {
  id: string;
  name: string;
  chips: number;
  dollarsInCents: number;
  buyInCount: number;
};

export type SettleRow = {
  id: string;
  name: string;
  buyInCount: number;
  dollarsInCents: number;
  chips: number;
  cashCents: number;
  netCents: number;
};

export type Payment = {
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  cents: number;
};

/** Convert stacks to cents so the cash values add up to the dollars put in. */
export function settleSession(players: SettlePlayer[], chipsPerDollar: number): {
  rows: SettleRow[];
  payments: Payment[];
} {
  const totalIn = players.reduce((sum, player) => sum + player.dollarsInCents, 0);
  const raw = players.map((player) => (player.chips * 100) / chipsPerDollar);
  const floors = raw.map((value) => Math.floor(value + 1e-9));
  let remainder = totalIn - floors.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, frac: value - Math.floor(value + 1e-9) }))
    .sort((a, b) => b.frac - a.frac || a.index - b.index);

  const cash = floors.slice();
  // If stacks are worth more than the ledger (shouldn't happen), pull cents back.
  if (remainder < 0) {
    const reverse = [...order].reverse();
    let i = 0;
    while (remainder < 0 && reverse.length > 0) {
      const slot = reverse[i % reverse.length];
      if (cash[slot.index] > 0) {
        cash[slot.index] -= 1;
        remainder += 1;
      }
      i += 1;
      if (i > players.length * 100000) break;
    }
  } else {
    let i = 0;
    while (remainder > 0 && order.length > 0) {
      cash[order[i % order.length].index] += 1;
      remainder -= 1;
      i += 1;
    }
  }

  const rows: SettleRow[] = players.map((player, index) => ({
    id: player.id,
    name: player.name,
    buyInCount: player.buyInCount,
    dollarsInCents: player.dollarsInCents,
    chips: player.chips,
    cashCents: cash[index],
    netCents: cash[index] - player.dollarsInCents,
  }));

  const debtors = rows
    .filter((row) => row.netCents < 0)
    .map((row) => ({ ...row, left: -row.netCents }))
    .sort((a, b) => b.left - a.left);
  const creditors = rows
    .filter((row) => row.netCents > 0)
    .map((row) => ({ ...row, left: row.netCents }))
    .sort((a, b) => b.left - a.left);

  const payments: Payment[] = [];
  let d = 0;
  let c = 0;
  while (d < debtors.length && c < creditors.length) {
    const amount = Math.min(debtors[d].left, creditors[c].left);
    if (amount > 0) {
      payments.push({
        fromId: debtors[d].id,
        fromName: debtors[d].name,
        toId: creditors[c].id,
        toName: creditors[c].name,
        cents: amount,
      });
    }
    debtors[d].left -= amount;
    creditors[c].left -= amount;
    if (debtors[d].left === 0) d += 1;
    if (creditors[c].left === 0) c += 1;
  }

  return { rows, payments };
}
