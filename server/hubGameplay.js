const { randomInt } = require("node:crypto");
const { createRound } = require("../client/src/game/createRound.ts");
const { createBotScheduler } = require("../client/src/game/botScheduler.ts");
const { logDeal } = require("../client/src/game/matchJournal.ts");
const { projectRound, getDeadline } = require("../client/src/game/projectRound.ts");
const { roundPacket } = require("../client/src/game/roundViewSync.ts");
const { applyDepartures, beginPlay, expireTurn, playTurn } = require("../client/src/game/turn.ts");
const { allPlayersMemorized, memorizeCard, setMemorizationReady } = require("../client/src/game/memorization.ts");
const { advanceRoundSetup, scheduleNextRound, toggleNextVariant, toggleVariantProposal } = require("../client/src/game/roundCycle.ts");
const { shiftGameClock } = require("../client/src/game/gameClock.ts");
const { dealAnonymousProfiles } = require("../client/src/game/anonymousProfiles.ts");
const { dealingMs, roundStartMs } = require("../shared/roundTiming.json");

const random = () => randomInt(2 ** 32) / 2 ** 32;
const { available, sameVisit } = require("../shared/participants.ts");
const activeMembers = (hub) => hub.players.filter((member) => !member.waitingForBot);

function firstServerRound(hub, at, countdown = roundStartMs) {
  const game = createRound(activeMembers(hub).filter(available).map((player) => ({ ...player, totalScore: 0 })),
    hub.variants, hub.endThreshold, 1, random, true);
  return logDeal({ ...game, matchId: `${hub.id}:${hub.gameNumber}`, isUnranked: hub.isUnranked,
    phase: "dealing", phaseDeadline: at + countdown + dealingMs,
    ...(hub.isAnonymous && { anonymousProfiles: dealAnonymousProfiles(game.players) }) }, at);
}

function createHubGameplay({ send, exists, changed, failure }) {
  const table = new WeakMap();

  function get(hub) {
    const entry = hub && table.get(hub);
    return entry?.gameNumber === hub?.gameNumber ? entry : undefined;
  }

  function view(hub, player, full = false) {
    const entry = get(hub);
    if (!entry || !player?.socketId || !player.connected || player.isBot) return;
    const now = entry.pausedAt ?? Date.now();
    const last = entry.views.get(player.id);
    const viewer = entry.state.players.some(p => sameVisit(p, player)) ? player.id : "";
    const projected = projectRound(entry.state, viewer, now, entry.state.phaseDeadline, hub.clockVersion);
    if (!projected) return;
    if (!viewer) projected.playerIds = projected.playerIds.filter(id => id !== player.id);
    const sequence = (last?.sequence ?? 0) + 1;
    const baseline = !full && last?.connection === player.connectionVersion ? last : undefined;
    send(player.socketId, hub.id, roundPacket(hub.gameNumber, sequence, projected, baseline));
    entry.views.set(player.id, { sequence, view: projected, connection: player.connectionVersion });
  }

  function broadcast(hub) {
    for (const player of hub.players) view(hub, player);
  }

  function set(hub, entry, state) {
    if (state === entry.state) return;
    const previous = entry.state;
    entry.state = state;
    changed(hub, previous, state);
    broadcast(hub);
  }

  function plan(hub, entry) {
    clearTimeout(entry.timer);
    if (!exists(hub) || hub.gameFinished || entry.pausedAt !== undefined || get(hub) !== entry) return;
    const state = entry.state;
    if (state.phase === "results" && !state.startingNextRound) return;
    const deadline = getDeadline(state, state.phaseDeadline);
    const bot = state.phase === "playing" && entry.bots.plan(state, Date.now(), hub.botDifficulty);
    if (deadline === null && !bot) return;
    const byBot = bot && (deadline === null || bot.at < deadline);
    const due = byBot ? bot.at : deadline;
    if (!Number.isFinite(due)) return;
    entry.timer = setTimeout(() => {
      if (!exists(hub) || get(hub) !== entry || entry.state !== state || entry.pausedAt !== undefined) return;
      try {
        const now = Date.now();
        const next = byBot ? bot.take()?.(state, now) ?? state
          : state.phase === "playing" ? expireTurn(state, state.turn.number, now)
          : state.phase === "memorization" ? beginPlay(state, now, random)
          : advanceRoundSetup(state.phase === "results"
            ? applyDepartures(state, new Set(activeMembers(hub).map(({ id }) => id)), now) : state,
          state.roundNumber, activeMembers(hub), now, hub.nextOptions?.isAnonymous ?? !!hub.isAnonymous);
        set(hub, entry, next);
        plan(hub, entry);
      } catch (error) { failure(hub, error); }
    }, Math.max(1, due - Date.now())).unref();
  }

  function activate(hub, state = firstServerRound(hub, Date.now())) {
    const prior = table.get(hub);
    clearTimeout(prior?.timer);
    const previousGames = prior?.state.journal && prior.gameNumber < hub.gameNumber
      ? [...prior.previousGames, prior.state.journal] : [];
    const entry = { gameNumber: hub.gameNumber, state, previousGames, startedAt: prior?.startedAt ?? Date.now(),
      bots: createBotScheduler(undefined, random), views: new Map() };
    table.set(hub, entry);
    hub.authoritative = true;
    hub.clockVersion++;
    plan(hub, entry);
    return entry;
  }

  function refresh(hub) {
    const entry = get(hub);
    if (!entry) return;
    if (!exists(hub)) { clearTimeout(entry.timer); return; }
    if (hub.hostPause && entry.state.startingNextRound) {
      delete hub.startingRound;
      entry.state = { ...entry.state, phaseDeadline: null, startingNextRound: undefined, nextRoundUnranked: undefined };
      broadcast(hub);
    }
    const stoppedAt = hub.manualPause?.startedAt ?? hub.hostPause?.startedAt;
    if (stoppedAt !== undefined) {
      if (entry.pausedAt === undefined) entry.pausedAt = stoppedAt;
      clearTimeout(entry.timer);
      return;
    }
    if (entry.pausedAt !== undefined) {
      entry.state = shiftGameClock(entry.state, Date.now() - entry.pausedAt);
      delete entry.pausedAt;
      broadcast(hub);
      plan(hub, entry);
    }
    if (entry.state.phase === "results") return;
    const players = new Set(entry.state.players.filter(p => hub.players.some(m => sameVisit(p, m))).map(p => p.id));
    let state = entry.state;
    for (const [id, score] of Object.entries(state.departedScores ?? {})) {
      if (score.absent && !hub.players.some(m => sameVisit({ id, visit: score.visit }, m))) {
        state = { ...state, departedScores: { ...state.departedScores, [id]: { ...score, absent: false } } };
      }
    }
    const next = applyDepartures(state, players, Date.now());
    if (next !== entry.state) {
      set(hub, entry, next);
      plan(hub, entry);
    }
  }

  function startNext(hub, roundNumber) {
    const entry = get(hub);
    if (!entry) return false;
    const next = scheduleNextRound(entry.state, roundNumber, Date.now(), hub.nextOptions?.isUnranked ?? !!hub.isUnranked);
    if (next === entry.state) return false;
    set(hub, entry, next);
    plan(hub, entry);
    return true;
  }

  function command(hub, player, message) {
    const entry = get(hub);
    if (!entry || !message || message.clockVersion !== hub.clockVersion || entry.pausedAt !== undefined ||
        player.isBot || !player.connected || player.waitingForBot || hub.restartAt || (hub.gameFinished && message.type !== "variant-change")) return;
    const state = entry.state;
    if (message.roundNumber !== state.roundNumber ||
        !(player.isHost && message.type === "variant-change") &&
        !state.players.some(p => sameVisit(p, player) && !p.hasLeft)) return;
    const now = Date.now();
    const deadline = getDeadline(state, state.phaseDeadline);
    if (deadline !== null && now >= deadline && state.phase !== "results") return;
    let next = state;
    if (message.type === "memorize" && typeof message.revealed === "boolean") {
      next = memorizeCard(state, player.id, message.position, now, state.phaseDeadline, message.revealed);
    } else if (message.type === "memorization-ready" && typeof message.ready === "boolean") {
      next = setMemorizationReady(state, player.id, message.ready, now, state.phaseDeadline);
      if (allPlayersMemorized(next)) next = beginPlay(next, now, random);
    } else if (message.type === "turn-action") {
      next = playTurn(state, player.id, message.turnNumber, message.action, now);
    } else if (message.type === "variant-change" && player.isHost && typeof message.variant === "string") {
      next = toggleNextVariant(state, state.roundNumber, message.variant);
    } else if (message.type === "variant-proposal" && !player.isHost && typeof message.variant === "string" &&
        typeof message.enabled === "boolean") {
      next = toggleVariantProposal(state, state.roundNumber, player.id, message.variant, message.enabled);
    }
    if (next === state) return;
    set(hub, entry, next);
    plan(hub, entry);
  }

  return { activate, broadcast, command, get, refresh, startNext, view,
    drop(hub) { clearTimeout(table.get(hub)?.timer); table.delete(hub); delete hub.authoritative; } };
}

module.exports = { createHubGameplay, firstServerRound };
