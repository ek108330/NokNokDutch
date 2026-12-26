import { nextRound, play, start, targets, type Game } from "./engine.ts";
import { score } from "./deck.ts";
import type { Hub } from "../hubTypes.ts";

export const durations = [15, 30, 45, 60] as const;
export const goals = [100, 200, 300] as const;

export function createCard7(hub: Hub, now: number) {
  return start(hub.players.map(player => player.id), now, Math.random, {
    goal: goals.find(goal => goal === hub.endThreshold) ?? 100,
    seconds: hub.seconds ?? 30,
  });
}

export function project(game: Game) {
  return {
    version: game.version, phase: game.phase, decision: game.decision, players: game.players,
    count: game.stock.length, discard: game.discard.at(-1), options: targets(game),
    winners: game.winners, roundWinners: game.roundWinners,
    round: game.history.length + Number(game.phase === "playing"),
    results: game.phase === "playing" ? undefined : game.history.at(-1),
  };
}
export type Card7View = ReturnType<typeof project>;
export type Choice = "draw" | "stop" | "next" | { targetId: string };

export function choose(game: Game, playerId: string, choice: Choice, now: number) {
  if (choice === "next") return nextRound(game, now, Math.random);
  const input = { playerId, version: game.version };
  if (choice === "draw" || choice === "stop") return play(game, { ...input, action: choice }, now, Math.random);
  if (!choice || typeof choice.targetId !== "string") return false;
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
  const options = targets(game);
  if (options.length) return choose(game, player.id, { targetId: options[Math.floor(Math.random() * options.length)] }, now);
  const limit = { beginner: 16, easy: 20, "standard-v2": 24, standard: 26, expert: 28 }[hub.botDifficulty ?? "standard-v2"];
  return choose(game, player.id, score(player.cards).points >= limit ? "stop" : "draw", now);
}
