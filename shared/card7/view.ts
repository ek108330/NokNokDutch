import { botChoice } from "./bot.ts";
import { nextRound, play, start, targets, type Game } from "./engine.ts";
import type { Hub } from "../hubTypes.ts";

export const durations = [15, 30, 45, 60] as const;
export const goals = [100, 200, 300] as const;

export function createCard7(hub: Hub, now: number) {
  return start(hub.players.map(player => player.id), now, Math.random, {
    goal: goals.find(goal => goal === hub.endThreshold) ?? 100,
    seconds: hub.seconds ?? 30,
  });
}

export function project(game: Game, nextAt?: number) {
  const effects = game.stack.flatMap(t => t.action !== "draw" && t.effect ? [t.effect] : []);
  const discard = game.discard.findLast(card => !effects.some(e => e.card.id === card.id));
  return {
    nextAt, effects, proposals: [] as { playerId: string; variant: typeof durations[number] }[],
    motion: game.motion, saving: false, forced: game.stack.filter(t => t.forced).length, version: game.version, phase: game.phase, decision: game.decision, players: game.players,
    count: game.stock.length, discard, options: targets(game),
    winners: game.winners, roundWinners: game.roundWinners,
    round: game.history.length + Number(game.phase === "playing"),
    results: game.phase === "playing" ? undefined : game.history.at(-1),
  };
}
export type Card7View = ReturnType<typeof project>;
export type Choice = "draw" | "stop" | "next" | "replay" | { targetId: string } | { seconds: typeof durations[number] } | { replay: typeof goals[number] };

export function choose(game: Game, playerId: string, choice: Choice, now: number) {
  if (choice === "replay") return false;
  if (choice === "next") return nextRound(game, now, Math.random);
  const input = { playerId, version: game.version };
  if (choice === "draw" || choice === "stop") return play(game, { ...input, action: choice }, now, Math.random);
  if (!choice || typeof choice !== "object" || !("targetId" in choice) || typeof choice.targetId !== "string") return false;
  return play(game, { ...input, action: "target", targetId: choice.targetId }, now, Math.random);
}

export function automatic(game: Game, hub: Hub, now: number) {
  const decision = game.decision;
  if (!decision) return false;
  const player = game.players[decision.seat];
  if (now >= decision.deadline) {
    return play(game, { playerId: player.id, version: game.version, action: "timeout" }, now, Math.random);
  }
  if (!hub.players.find(member => member.id === player.id)?.isBot) return false;
  return choose(game, player.id, botChoice(game, hub.botDifficulty ?? "standard-v2"), now);
}
