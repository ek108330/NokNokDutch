import { available, canDeal, entryScore } from "../participants.ts";
import { botChoice } from "./bot.ts";
import { goals, nextRound, play, start, targets, type Game, type Swap } from "./engine.ts";
import type { Hub } from "../hubTypes.ts";

export const durations = [15, 30, 45, 60] as const;
export { goals };

export function createCard7(hub: Hub, now: number) {
  const game = start(hub.players.filter(available).map(player => player.id), now, Math.random, {
    goal: goals.find(goal => goal === hub.endThreshold) ?? 200,
    seconds: durations.find(s => s === hub.seconds) ?? 30,
  });
  game.visits = Object.fromEntries(hub.players.filter(available).map(p => [p.id, p.visit ?? 1]));
  return game;
}

export function project(game: Game, nextAt?: number) {
  const effects = game.stack.flatMap(t => t.action !== "draw" && t.effect ? [{
    ...t.effect, player: game.players[t.seat].id, deferred: t.deferred ?? [],
    remaining: game.stack.filter(draw => draw.forced && draw.effect?.card.id === t.effect!.card.id).length,
  }] : []);
  const discard = game.discard.findLast(card => !effects.some(e => e.card.id === card.id));
  return {
    nextAt, reserved: game.reserved, effects, proposals: [] as { playerId: string; variant: typeof durations[number] }[],
    motion: game.motion, saving: false, forced: effects.at(-1)?.remaining ?? 0, version: game.version, phase: game.phase, decision: game.decision, players: game.players,
    count: game.stock.length, discard, options: targets(game),
    winners: game.winners, roundWinners: game.roundWinners,
    round: game.history.length + Number(game.phase === "playing"),
    results: game.phase === "playing" ? undefined : game.history.at(-1),
  };
}
export type Card7View = ReturnType<typeof project> & { swapSelection?: number; actionAt?: number; actionId?: string };
export type Choice = "draw" | "stop" | "next" | "replay" | Swap | { swapSelection: number | null } | { targetId: string; cardId?: number } | { seconds: typeof durations[number] } | { goal: typeof goals[number] } | { replay: typeof goals[number] };

export function advanceRound(game: Game, hub: Hub, now: number) {
  if (game.phase !== "results" || !canDeal(hub.players)) return false;
  const previous = new Map(Object.entries(game.reserved ?? {}));
  for (const seat of game.players) previous.set(seat.id, seat.total);
  const departed = { ...game.departed };
  const returning = new Map<string, number>();
  for (const [id, total] of previous) {
    const member = hub.players.find(p => p.id === id);
    if (member && (member.visit ?? 1) === (game.visits?.[id] ?? 1)) returning.set(id, total);
    else departed[id] = total;
  }
  const initial = entryScore([...returning.values()], Math.min);
  const present = hub.players.filter(available);
  const totals = new Map(present.map(p => [p.id, returning.get(p.id) ?? initial(departed[p.id])]));
  const arrivals = present.filter(p => !game.players.some(s => s.id === p.id && s.status !== "left"));
  game.settings.seconds = durations.find(s => s === hub.seconds) ?? 30;
  game.settings.goal = goals.find(goal => goal === hub.endThreshold) ?? game.settings.goal;
  if (!nextRound(game, now, Math.random, arrivals.map(p => p.id), totals)) return false;
  game.departed = departed;
  game.reserved = Object.fromEntries([...returning].filter(([id]) => !totals.has(id)));
  game.visits = Object.fromEntries(hub.players.filter(p => totals.has(p.id) || returning.has(p.id)).map(p => [p.id, p.visit ?? 1]));
  return true;
}

export function choose(game: Game, playerId: string, choice: Choice, now: number) {
  if (choice === "replay" || choice === "next") return false;
  const input = { playerId, version: game.version };
  if (choice === "draw" || choice === "stop") return play(game, { ...input, action: choice }, now, Math.random);
  if (!choice || typeof choice !== "object" || !("targetId" in choice) || typeof choice.targetId !== "string") return false;
  if ("give" in choice && "take" in choice) return play(game, { ...input, action: "swap",
    targetId: choice.targetId, give: choice.give, take: choice.take }, now, Math.random);
  return play(game, { ...input, action: "target", targetId: choice.targetId, cardId: choice.cardId }, now, Math.random);
}

export function automatic(game: Game, hub: Hub, now: number, selected?: number) {
  const decision = game.decision;
  if (!decision) return false;
  const player = game.players[decision.seat];
  if (now >= decision.deadline) {
    return play(game, { playerId: player.id, version: game.version, action: "timeout" }, now, Math.random, selected);
  }
  if (!hub.players.find(member => member.id === player.id)?.isBot) return false;
  return choose(game, player.id, botChoice(game, hub.botDifficulty ?? "standard-v2"), now);
}
