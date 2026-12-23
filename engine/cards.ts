export type Suit = "s" | "h" | "d" | "c";

export type Card = {
  rank: number;
  suit: Suit;
};

export const SUITS: Suit[] = ["s", "h", "d", "c"];
export const RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

const RANK_LABEL: Record<number, string> = {
  2: "2",
  3: "3",
  4: "4",
  5: "5",
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "T",
  11: "J",
  12: "Q",
  13: "K",
  14: "A",
};

export function cardId(card: Card): string {
  return `${RANK_LABEL[card.rank]}${card.suit}`;
}

export function parseCard(id: string): Card {
  const suit = id.slice(-1) as Suit;
  const label = id.slice(0, -1);
  const normalized = label === "10" ? "T" : label;
  const rank = Object.entries(RANK_LABEL).find(([, value]) => value === normalized)?.[0];
  if (!rank || !SUITS.includes(suit)) {
    throw new Error(`Bad card ${id}`);
  }
  return { rank: Number(rank), suit };
}

export function freshDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ rank, suit });
    }
  }
  return deck;
}

export function shuffle(deck: Card[], randomInt: (max: number) => number): Card[] {
  const next = deck.slice();
  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const swap = next[i];
    next[i] = next[j];
    next[j] = swap;
  }
  return next;
}

export function rankLabel(rank: number): string {
  return RANK_LABEL[rank] ?? String(rank);
}
