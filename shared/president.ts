export type PresidentOptions = { doubleDeck: boolean; jokers: boolean; exchanges: boolean };
export const presidentLabels = { jokers: "Jokers", exchanges: "Échanges", doubleDeck: "2 jeux" };
export const titles = ["Président", "Vice-président", "Neutre", "Vice-trou du cul", "Trou du cul"];
export const ranks = ["3", "4", "5", "6", "7", "8", "9", "10", "V", "D", "R", "A", "2"];
// Four copies per rank and two jokers in each block of 54 physical cards.
export const rank = (card: number) => Math.floor(card % 54 / 4);
export const joker = (card: number) => rank(card) === 13;
export const strength = (value: number, reversed: boolean) => reversed ? 12 - value : value;
export const giftValue = (card: number) => joker(card) ? 11.5 : rank(card);
export const ordered = (hand: number[]) => [...hand].sort((a,b) => giftValue(b) - giftValue(a) || a - b);
export const closer = (reversed: boolean) => reversed ? 0 : 12;
export const roleAt = (place: number, n: number) => place === 0 ? 0 : place === n-1 ? 4 :
  n < 4 ? 2 : place === 1 ? 1 : place === n-2 ? 3 : 2;
export type Play = { id: string; cards: number[]; value: number };
export type Move = Pick<Play, "cards" | "value">;
export type Result = { id: string; name: string; role: number; score: number; total: number; wins: number; penalty: boolean };
export const transferStepMs = 1800;
export type Transfer = { from: string; to: string; count: number; ready: boolean };
export type PresidentView = {
  version: number; round: number; phase: "exchange" | "transfer" | "play" | "results";
  players: { id: string; count: number; role?: number; passed: boolean }[];
  pile: Play[]; closed?: Play; reversed: boolean; turn?: string; skipped: boolean; deadline: number; started: number; receivedUntil?: number;
  transfers: Transfer[]; results: Result[]; history: Result[][]; saving?: boolean; saveError?: boolean;
};
export type PrivateHand = { hubId: string; version: number; cards: number[]; given?: number[]; received?: number[] };
export type PresidentAction = { type: "play"; cards: number[]; value: number } |
  { type: "give"; cards: number[] } | { type: "pass" | "next" | "retry" | "finish" };

export function legal(move: Move, last: Play | undefined, reversed: boolean, skipped: boolean) {
  const { cards, value } = move;
  if (!Number.isInteger(value) || value < 0 || value > 12 || !cards.length ||
      !cards.every(c => joker(c) ? value !== closer(reversed) : rank(c) === value)) return false;
  if (!last) return !skipped;
  return cards.length === last.cards.length && (skipped ? value === last.value :
    strength(value, reversed) >= strength(last.value, reversed));
}

// Equivalent suits give identical plays. Prefer natural cards for suggestions.
export function moves(hand: number[], last: Play | undefined, reversed: boolean, skipped: boolean) {
  const choices: Move[] = [];
  const wild = hand.filter(joker);
  for (let value = 0; value < ranks.length; value++) {
    const group = hand.filter(c => rank(c) === value);
    const max = group.length + (value === closer(reversed) ? 0 : wild.length);
    for (let size = last?.cards.length ?? 1; size <= max; size++) {
      const cards = group.slice(0, size).concat(wild.slice(0, Math.max(0, size - group.length)));
      if (legal({ cards, value }, last, reversed, skipped)) choices.push({ cards, value });
      if (last) break;
    }
  }
  return choices;
}
export type PresidentProfile = {
  counts: number[]; best: number; streak: number; points: number; series: number; plays: number;
  priorCounts: number[]; bestScore: number; mostWins: number; mostSafe: number;
  games: number; victories: number; penalties: number; rating: number; trend: { date: number; value: number }[];
  rivals: { name: string; difficulty: import("./hubTypes").BotDifficulty; rounds: number; ahead: number }[];
  recent: { match: string; number: number; started: number; events: { name: string; counts: number[] }[];
    interactions: { type: string; from: string; to: string }[]; date: number; results: Result[]; me: string }[];
};
