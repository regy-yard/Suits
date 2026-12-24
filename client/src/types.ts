export type Card = { rank: number; suit: "s" | "h" | "d" | "c" };

export type PublicPlayer = {
  id: string;
  name: string;
  seat: number;
  chips: number;
  sittingOut: boolean;
  removed: boolean;
  connected: boolean;
  folded: boolean;
  allIn: boolean;
  streetBet: number;
  inHand: boolean;
  isHost: boolean;
  hole: (Card | null)[];
  handName: string | null;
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

export type LedgerEntry = {
  id: string;
  playerId: string;
  name: string;
  kind: "buyin" | "rebuy";
  dollarsCents: number;
  chips: number;
  at: number;
};

export type TableState = {
  id: string;
  code: string;
  name: string;
  phase: "lobby" | "hand" | "between" | "ended";
  paused: boolean;
  closed: boolean;
  settingsLocked: boolean;
  buyInCents: number;
  chipsPerDollar: number;
  startingStack: number;
  smallBlind: number;
  bigBlind: number;
  handNumber: number;
  buttonSeat: number | null;
  street: string | null;
  community: Card[];
  pot: number;
  currentBet: number;
  toActId: string | null;
  actionDeadline: number | null;
  nextHandAt: number | null;
  players: PublicPlayer[];
  you: {
    id: string;
    name: string;
    seat: number;
    chips: number;
    sittingOut: boolean;
    removed: boolean;
    isHost: boolean;
    hole: Card[];
  } | null;
  legal: LegalActions | null;
  result: {
    handNumber: number;
    pots: { amount: number; winners: { playerId: string; name: string; amount: number; handName: string | null }[] }[];
    board: Card[];
    shown: { playerId: string; name: string; cards: Card[]; handName: string }[];
  } | null;
  ledger: LedgerEntry[];
  log: string[];
  settlement: {
    rows: {
      id: string;
      name: string;
      buyInCount: number;
      dollarsInCents: number;
      chips: number;
      cashCents: number;
      netCents: number;
    }[];
    payments: { fromId: string; fromName: string; toId: string; toName: string; cents: number }[];
  } | null;
  serverNow: number;
};

export function money(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toFixed(2)}`;
}

export function signedMoney(cents: number): string {
  if (cents > 0) return `+${money(cents)}`;
  return money(cents);
}

export function chipMoney(chips: number, chipsPerDollar: number): string {
  return money(Math.round((chips * 100) / chipsPerDollar));
}

export function dollarsToChips(dollars: number, chipsPerDollar: number): number {
  return Math.round(dollars * chipsPerDollar);
}

export function chipsToDollarInput(chips: number, chipsPerDollar: number): string {
  return (chips / chipsPerDollar).toFixed(2);
}
