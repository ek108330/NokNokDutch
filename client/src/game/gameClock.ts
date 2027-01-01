import type { GameState } from "./gameTypes";
import { GAME_CONFIG } from "../config/gameConfig.ts";
import { TURN_DURATION_MS } from "./turn.ts";

// Saved clocks are relative to the device which wrote the game.
export function restoreGameClock(state: GameState, saved: number, now: number): GameState {
  const at = Number.isFinite(saved) ? saved : 0;
  const invalid = (deadline: number | null) => !Number.isFinite(deadline) || deadline! <= 0 ||
    deadline! > at + TURN_DURATION_MS + GAME_CONFIG.round.roundStartMs;
  if (state.turn && invalid(state.turn.deadline)) {
    state = { ...state, turn: { ...state.turn, deadline: at + TURN_DURATION_MS } };
  }
  if ((state.phase === "dealing" || state.phase === "memorization" || state.startingNextRound) &&
      invalid(state.phaseDeadline)) {
    const delay = state.startingNextRound ? GAME_CONFIG.round.roundStartMs :
      state.phase === "dealing" ? GAME_CONFIG.round.dealingMs : GAME_CONFIG.round.memorizationMs;
    state = { ...state, phaseDeadline: at + delay };
  }
  return shiftGameClock(state, now - at);
}

export function resumeGameClock(state: GameState, pausedFor: number): GameState {
  if (pausedFor <= 0) return state;
  return shiftGameClock(state, pausedFor);
}

export function shiftGameClock(state: GameState, offset: number): GameState {
  return {
    ...state,
    phaseDeadline: state.phaseDeadline === null ? null : state.phaseDeadline + offset,
    turn: state.turn && { ...state.turn, deadline: state.turn.deadline + offset },
    cardMotion: state.cardMotion && { ...state.cardMotion, at: state.cardMotion.at + offset },
    reaction: state.reaction.presentedAt === null ? state.reaction
      : { ...state.reaction, presentedAt: state.reaction.presentedAt + offset,
        ...(state.reaction.recentChanges && { recentChanges: state.reaction.recentChanges.map(
          (change) => ({ ...change, at: change.at + offset })) }) },
    dutch: state.dutch?.announcedAt === undefined ? state.dutch
      : { ...state.dutch, announcedAt: state.dutch.announcedAt + offset },
  };
}
