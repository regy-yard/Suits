import type { Card } from "./cards.ts";

export type HandScore = {
  rank: number;
  kickers: number[];
  name: string;
};

const NAMES = [
  "High card",
  "Pair",
  "Two pair",
  "Three of a kind",
  "Straight",
  "Flush",
  "Full house",
  "Four of a kind",
  "Straight flush",
];

function straightHigh(ranks: number[]): number | null {
  const unique = [...new Set(ranks)].sort((a, b) => b - a);
  if (unique.includes(14)) unique.push(1);
  for (let i = 0; i + 4 < unique.length; i += 1) {
    let ok = true;
    for (let step = 0; step < 4; step += 1) {
      if (unique[i + step] - 1 !== unique[i + step + 1]) ok = false;
    }
    if (ok) return unique[i] === 1 ? 5 : unique[i];
  }
  return null;
}

export function scoreFive(cards: Card[]): HandScore {
  const ranks = cards.map((card) => card.rank).sort((a, b) => b - a);
  const flush = cards.every((card) => card.suit === cards[0].suit);
  const straight = straightHigh(ranks);
  const counts = new Map<number, number>();
  for (const rank of ranks) counts.set(rank, (counts.get(rank) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);

  if (flush && straight) {
    return { rank: 8, kickers: [straight], name: straight === 14 ? "Royal flush" : "Straight flush" };
  }
  if (groups[0][1] === 4) {
    return { rank: 7, kickers: [groups[0][0], groups[1][0]], name: NAMES[7] };
  }
  if (groups[0][1] === 3 && groups[1][1] === 2) {
    return { rank: 6, kickers: [groups[0][0], groups[1][0]], name: NAMES[6] };
  }
  if (flush) {
    return { rank: 5, kickers: ranks, name: NAMES[5] };
  }
  if (straight) {
    return { rank: 4, kickers: [straight], name: NAMES[4] };
  }
  if (groups[0][1] === 3) {
    const kickers = groups.filter((group) => group[1] === 1).map((group) => group[0]);
    return { rank: 3, kickers: [groups[0][0], ...kickers], name: NAMES[3] };
  }
  if (groups[0][1] === 2 && groups[1][1] === 2) {
    const high = Math.max(groups[0][0], groups[1][0]);
    const low = Math.min(groups[0][0], groups[1][0]);
    const kicker = groups.find((group) => group[1] === 1)?.[0] ?? 0;
    return { rank: 2, kickers: [high, low, kicker], name: NAMES[2] };
  }
  if (groups[0][1] === 2) {
    const kickers = groups.filter((group) => group[1] === 1).map((group) => group[0]);
    return { rank: 1, kickers: [groups[0][0], ...kickers], name: NAMES[1] };
  }
  return { rank: 0, kickers: ranks, name: NAMES[0] };
}

export function compareScore(a: HandScore, b: HandScore): number {
  if (a.rank !== b.rank) return a.rank - b.rank;
  const len = Math.max(a.kickers.length, b.kickers.length);
  for (let i = 0; i < len; i += 1) {
    const delta = (a.kickers[i] ?? 0) - (b.kickers[i] ?? 0);
    if (delta !== 0) return delta;
  }
  return 0;
}

function combinations<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  const walk = (start: number, picked: T[]) => {
    if (picked.length === size) {
      out.push(picked.slice());
      return;
    }
    for (let i = start; i < items.length; i += 1) {
      picked.push(items[i]);
      walk(i + 1, picked);
      picked.pop();
    }
  };
  walk(0, []);
  return out;
}

export function bestHand(cards: Card[]): HandScore {
  if (cards.length < 5) throw new Error("Need at least 5 cards");
  let best: HandScore | null = null;
  for (const combo of combinations(cards, 5)) {
    const score = scoreFive(combo);
    if (!best || compareScore(score, best) > 0) best = score;
  }
  return best!;
}
