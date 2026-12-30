export type Card = { id: number } & (
  | { kind: "number"; value: number }
  | { kind: "minus"; value: number }
  | { kind: "half" | "last" | "four" | "chance" | "swap" | "erase" }
);

export function deck(): Card[] {
  const cards: Card[] = [];
  for (let value = 0; value <= 12; value++) {
    for (let copy = 0; copy < Math.max(1, value); copy++) {
      cards.push({ id: cards.length, kind: "number", value });
    }
  }
  for (const value of [2, 4, 6, 8, 10]) cards.push({ id: cards.length, kind: "minus", value });
  cards.push({ id: cards.length, kind: "half" });
  for (const kind of ["last", "four", "chance", "swap", "erase"] as const) {
    for (let copy = 0; copy < 3; copy++) cards.push({ id: cards.length, kind });
  }
  return cards;
}

export const deckSize = deck().length;

export function shuffle<T>(cards: T[], random: () => number) {
  for (let i = cards.length - 1; i > 0; i--) {
    const index = Math.floor(random() * (i + 1));
    [cards[i], cards[index]] = [cards[index], cards[i]];
  }
  return cards;
}

// 6 through 12, plus half their sum rounded down, then the 7 d'or.
export const maxRoundPoints = 124;

export function score(cards: Card[], eliminated = false, secured = true, hadChance = false) {
  let sum = 0;
  let penalty = 0;
  let count = 0;
  let halves = 0;
  const numbers = new Set<number>();
  for (const card of cards) {
    if (card.kind === "number") {
      count++;
      sum += card.value;
      numbers.add(card.value);
    }
    if (card.kind === "minus") penalty += card.value;
    if (card.kind === "half") halves++;
    if (card.kind === "chance") hadChance = true;
  }
  let subtotal = sum - penalty;
  for (let i = 0; i < halves; i++) subtotal = Math.floor(subtotal / 2);
  const bonus = !eliminated && numbers.size === 7 ? (hadChance ? 15 : 30) : 0;
  const net = eliminated ? 0 : Math.max(0, subtotal);
  const straight = !eliminated && (secured || bonus > 0) && count >= 3 && numbers.size === count &&
    Math.max(...numbers) - Math.min(...numbers) === count - 1;
  const straightBonus = straight ? Math.floor(net / 2) : 0;
  return { sum, subtotal, penalty, bonus, straight, straightBonus, points: net + straightBonus + bonus };
}
