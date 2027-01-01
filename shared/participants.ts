import type { HubPlayer } from "./hubTypes";

type Member = Pick<HubPlayer, "id" | "connected" | "isBot" | "waitingForBot" | "visit">;

export function available(player: Pick<Member, "connected" | "isBot" | "waitingForBot">) {
  return !player.waitingForBot && (player.connected || !!player.isBot);
}

export function canDeal(players: readonly Member[]) {
  const present = players.filter(available);
  return present.length >= 2 && present.some(p => !p.isBot);
}

export function sameVisit(a: Pick<Member, "id" | "visit">, b?: Pick<Member, "id" | "visit">) {
  return a.id === b?.id && (a.visit ?? 1) === (b.visit ?? 1);
}

// Take one snapshot before seating a group. A returner's old score only affects their own entry.
export function entryScore(scores: number[], worst: (...values: number[]) => number) {
  const baseline = scores.length ? worst(...scores) : undefined;
  return (previous?: number) => previous === undefined ? baseline ?? 0 :
    baseline === undefined ? previous : worst(previous, baseline);
}
