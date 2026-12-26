export type Card = { id: number } & (
  | { kind: "number"; value: number }
  | { kind: "minus"; value: number }
  | { kind: "half" | "last" | "four" | "chance" }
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
  for (const kind of ["last", "four", "chance"] as const) {
    for (let copy = 0; copy < 3; copy++) cards.push({ id: cards.length, kind });
  }
  return cards;
}

export function shuffle(cards: Card[], random: () => number) {
  for (let i = cards.length - 1; i > 0; i--) {
    const index = Math.floor(random() * (i + 1));
    [cards[i], cards[index]] = [cards[index], cards[i]];
  }
  return cards;
}

export function score(cards: Card[], eliminated = false) {
  let sum = 0;
  let penalty = 0;
  const numbers = new Set<number>();
  for (const card of cards) {
    if (card.kind === "number") {
      sum += card.value;
      numbers.add(card.value);
    }
    if (card.kind === "minus") penalty += card.value;
  }
  const subtotal = cards.some(card => card.kind === "half") ? Math.floor(sum / 2) : sum;
  const bonus = !eliminated && numbers.size === 7 ? 15 : 0;
  return { sum, subtotal, penalty, bonus, points: eliminated ? 0 : Math.max(0, subtotal - penalty) + bonus };
}
