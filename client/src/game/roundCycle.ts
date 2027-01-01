import { available, entryScore, sameVisit } from "../../../shared/participants.ts";
import { GAME_CONFIG } from "../config/gameConfig.ts";
import { createRound } from "./createRound.ts";
import type { GameState, GamePlayer } from "./gameTypes";
import type { GameVariants } from "./variants";
import type { HubPlayer } from "../../../shared/hubTypes";
import { rankPlayers } from "./hands.ts";
import { logDeal } from "./matchJournal.ts";
import { dealAnonymousProfiles } from "./anonymousProfiles.ts";
import roundTiming from "../../../shared/roundTiming.json" with { type: "json" };

type RoundMember = Pick<HubPlayer, "id" | "pseudo" | "connected" | "accountId" | "isBot" | "zeroScoreRound" | "visit" | "waitingForBot">;

export function variantsChanged(previous: GameVariants, next: GameVariants) {
  return (Object.keys(previous) as (keyof GameVariants)[]).some((key) => previous[key] !== next[key]);
}

export function toggleNextVariant(state: GameState, roundNumber: number, key: keyof GameVariants): GameState {
  const { result } = state;
  if (state.phase !== "results" || state.startingNextRound || state.roundNumber !== roundNumber || !result ||
      !Object.hasOwn(result.nextVariants, key)) return state;
  return {
    ...state,
    result: {
      ...result,
      nextVariants: { ...result.nextVariants, [key]: !result.nextVariants[key] },
      variantProposals: result.variantProposals?.filter((proposal) => proposal.variant !== key),
    },
  };
}

export function toggleVariantProposal(
  state: GameState, roundNumber: number, playerId: string, key: keyof GameVariants, enabled: boolean,
): GameState {
  const { result } = state;
  if (state.phase !== "results" || state.startingNextRound || state.roundNumber !== roundNumber || !result ||
      !Object.hasOwn(result.nextVariants, key) || enabled === result.nextVariants[key]) return state;
  const proposals = result.variantProposals ?? [];
  const isSameProposal = (proposal: (typeof proposals)[number]) => proposal.playerId === playerId && proposal.variant === key;
  const variantProposals = proposals.some(isSameProposal)
    ? proposals.filter((proposal) => !isSameProposal(proposal)) : [...proposals, { playerId, variant: key, enabled }];
  return { ...state, result: { ...result, variantProposals } };
}

export function scheduleNextRound(state: GameState, roundNumber: number, now: number, isUnranked = !!state.isUnranked): GameState {
  if (state.phase !== "results" || state.startingNextRound || state.roundNumber !== roundNumber ||
      !state.result || state.result.gameWinnerIds.length) return state;
  return { ...state, startingNextRound: true, nextRoundUnranked: isUnranked ? true : undefined,
    phaseDeadline: now + roundTiming.roundStartMs };
}

function chooseOpeningPlayer(players: GamePlayer[], winners: string[], random: () => number) {
  const availableWinners = players.filter(({ id }) => winners.includes(id));
  const bestRoundScore = Math.min(...players.map(({ roundScore }) => roundScore));
  const candidates = availableWinners.length
    ? availableWinners
    : players.filter(({ roundScore }) => roundScore === bestRoundScore);
  const highestTotal = Math.max(...candidates.map(({ totalScore }) => totalScore));
  const tied = candidates.filter(({ totalScore }) => totalScore === highestTotal);
  return tied[Math.floor(random() * tied.length)].id;
}

export function startNextRound(
  state: GameState,
  roundNumber: number,
  members: readonly RoundMember[],
  now: number,
  random = Math.random,
  anonymous = !!state.anonymousProfiles,
): GameState {
  const { result } = state;
  if (state.phase !== "results" || state.roundNumber !== roundNumber ||
      !result || result.gameWinnerIds.length > 0) return state;

  const isUnranked = state.startingNextRound ? state.nextRoundUnranked : state.isUnranked;
  const switchingMode = isUnranked !== state.isUnranked;
  const previousRanks = new Map((switchingMode ? [] : rankPlayers(state.players)).map(({ player, rank }) => [player.id, rank]));
  const present = members.filter(available);
  if (present.length < GAME_CONFIG.players.min || !present.some(p => !p.isBot)) return state;
  const history = { ...state.departedScores };
  for (const { id, pseudo, totalScore, scoreHistory, visit, hasLeft } of state.players) {
    const alias = state.anonymousProfiles?.[id]?.pseudo;
    history[id] = { totalScore, scoreHistory, displayName: alias ?? pseudo, visit,
      ...(alias && { anonymous: true }), absent: !hasLeft };
  }
  const otherModeScores = switchingMode ? history : state.otherModeScores;
  const departedScores = { ...(switchingMode ? state.otherModeScores : history) };
  const returning = new Set<string>();
  for (const [id, score] of Object.entries(departedScores)) {
    const member = members.find(p => p.id === id);
    const reserved = sameVisit({ id, visit: score.visit }, member) && score.absent !== false;
    if (reserved) returning.add(id);
    departedScores[id] = { ...score, absent: reserved, imputed: undefined };
  }
  const initial = entryScore([...returning].map(id => departedScores[id].totalScore), Math.max);
  const players = state.players.filter(p => !p.hasLeft && present.some(m => sameVisit(p, m)));
  const participants = present.map(({ id, pseudo, accountId, isBot, visit }) => {
    const old = departedScores[id];
    const totalScore = returning.has(id) ? old.totalScore : initial(old?.totalScore);
    delete departedScores[id];
    return { id, pseudo, accountId, isBot, visit, totalScore,
      scoreHistory: returning.has(id) ? old.scoreHistory : [totalScore],
      previousRank: returning.has(id) ? previousRanks.get(id) : undefined };
  });
  const next = { ...createRound(participants, result.nextVariants, state.endThreshold, roundNumber + 1, Math.random, true), isUnranked };
  return {
    ...(state.journal ? logDeal({ ...next, matchId: state.matchId, journal: state.journal }, now) : next),
    ...(anonymous && { anonymousProfiles: dealAnonymousProfiles(participants, state.anonymousProfiles) }),
    phase: "dealing",
    phaseDeadline: now + GAME_CONFIG.round.dealingMs,
    departedScores,
    otherModeScores,
    openingPlayerId: switchingMode ? null : chooseOpeningPlayer(players.length ? players : next.players, result.winnerIds, random),
  };
}

export function advanceRoundSetup(
  state: GameState, roundNumber: number, members: readonly RoundMember[], now: number, anonymous?: boolean
): GameState {
  if (state.roundNumber !== roundNumber || state.phaseDeadline === null || now < state.phaseDeadline) return state;
  if (state.phase === "results" && state.startingNextRound) {
    const next = startNextRound(state, roundNumber, members, now, Math.random, anonymous);
    return next === state ? { ...state, phaseDeadline: null, startingNextRound: undefined, nextRoundUnranked: undefined } : next;
  }
  if (state.phase === "dealing") {
    return { ...state, phase: "memorization", phaseDeadline: now + GAME_CONFIG.round.memorizationMs };
  }
  return state;
}
