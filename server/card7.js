const { applyNextOptions, canContinueAlone, createHubBot, seatHubBot } = require("./hubManager");
const { advanceRound, createCard7, project, automatic, choose, durations, goals } = require("../shared/card7/view.ts");
const { botDelay, leave, sevenMs, swaps } = require("../shared/card7/engine.ts");
const { recordTableRound } = require("./tableSession");

function card7Tables(getHub, broadcast, save, replaceBots) {
  const games = new WeakMap();

  function drop(hub) {
    clearTimeout(games.get(hub)?.timer);
    games.delete(hub);
    delete hub.card7;
    delete hub.authoritative;
  }

  function persist(hub, entry, now) {
    const { game } = entry;
    const number = game.history.length;
    if (!number || entry.saved === number || entry.pending) return;
    recordTableRound(hub, number, new Map(game.history[number - 1].filter(r => r.status !== "left")
      .map(r => [r.id, r.points])), game.roundWinners, game.winners, game.history[number - 1]);
    const rows = game.history[number - 1].flatMap(row => {
      const accountId = entry.accounts.get(row.id);
      if (!accountId) return [];
      const won = game.winners.includes(row.id);
      const comeback = won && game.history.slice(0, -1).some(round => {
        const mine = round.find(r => r.id === row.id);
        return mine && round.every(r => r === mine || r.total > mine.total);
      });
      return [{ ...row, accountId, finished: game.phase === "finished", won, comeback, roundWon: game.roundWinners.includes(row.id) }];
    });
    if (!rows.length) { entry.saved = number; return; }
    const payload = { match: hub.id + ":" + entry.number, number, started: entry.started, at: now,
      ranked: !hub.isUnranked, rows };
    entry.pending = true;
    const retry = async () => {
      try {
        const changes = await save(payload);
        entry.saved = number;
        entry.pending = false;
        if (games.get(hub) !== entry || getHub(hub.id) !== hub) return;
        for (const change of changes) {
          const player = hub.players.find(p => p.accountId === change.accountId);
          if (player) player.rating = change.after;
        }
        hub.roundRating = { number, deltas: Object.fromEntries(rows.map(row => {
          const change = changes.find(c => c.accountId === row.accountId);
          return [row.id, change ? change.after - change.before : 0];
        })) };
        broadcast();
      } catch (error) {
        console.error("Enregistrement Card7", error.code ?? error.name);
        setTimeout(retry, 3000).unref();
      }
    };
    void retry();
  }

  function refresh(hub) {
    const entry = games.get(hub);
    if (!entry || entry.number !== hub.gameNumber) return;
    const { game } = entry;
    const now = Date.now();
    for (const player of game.players) {
      if (!hub.players.some(member => member.id === player.id)) leave(game, player.id, now, Math.random, true);
    }
    const paused = hub.hostPause || hub.manualPause;
    if (paused) {
      entry.pausedAt ??= now;
      clearTimeout(entry.timer);
      entry.timer = null;
    } else if (entry.pausedAt !== undefined) {
      if (game.decision) game.decision.deadline += now - entry.pausedAt;
      if (game.roundStarted != null) game.roundStarted += now - entry.pausedAt;
      delete entry.pausedAt;
    }
    persist(hub, entry, now);
    if (game.phase === "results") entry.nextAt ??= now + 30000;
    else delete entry.nextAt;
    hub.card7 = { ...project(game, entry.nextAt), proposals: entry.proposals, saving: !!entry.pending };
    if (entry.selection?.version === game.version) hub.card7.swapSelection = entry.selection.id;
    else delete entry.selection;
    if (game.phase !== "playing" && hub.players.some(p => p.waitingForBot)) void replaceBots(hub);
    hub.gameFinished = game.phase === "finished" || game.phase === "abandoned";
    if (game.phase === "playing") delete hub.resultsRound;
    else hub.resultsRound = game.history.length;
    if (entry.timer && entry.version === game.version) return;
    clearTimeout(entry.timer);
    if (!game.decision || paused) return;
    entry.version = game.version;
    const actor = game.players[game.decision.seat];
    const bot = hub.players.find(player => player.id === actor.id)?.isBot;
    entry.timer = setTimeout(() => {
      entry.timer = null;
      if (getHub(hub.id) !== hub || games.get(hub) !== entry || hub.gameNumber !== entry.number) return;
      automatic(game, hub, Date.now());
      broadcast();
    }, bot ? botDelay(game, now) : Math.max(1, game.decision.deadline - now)).unref();
  }

  function begin(hub) {
    const game = createCard7(hub, Date.now());
    const accounts = new Map(hub.players.filter(p => p.accountId && !p.isBot).map(p => [p.id, p.accountId]));
    games.set(hub, { game, proposals: [], number: hub.gameNumber, accounts, started: Date.now() });
    hub.authoritative = true;
    hub.gameStarted = true;
    hub.gameUiVersion = 2;
    broadcast();
  }

  function action(current, request) {
    if (!current) return;
    const { hub, player } = current;
    const entry = games.get(hub);
    if (!entry || hub.id !== request?.hubId || hub.gameNumber !== request.gameNumber ||
        entry.game.version !== request.version || hub.hostPause || hub.manualPause ||
        (request.choice === "next" && !player.isHost && !(Date.now() >= entry.nextAt))) return;
    const choice = request.choice;
    if (choice?.swapSelection !== undefined) {
      // Share the highlight without advancing play or restarting the decision timer.
      const { decision, players, version } = entry.game;
      const id = choice.swapSelection;
      if (decision?.targetCard?.kind !== "swap" || Date.now() >= decision.deadline ||
          players[decision.seat].id !== player.id || (entry.selection?.id ?? null) === id ||
          (id !== null && !swaps(entry.game).some(pair => pair.give === id || pair.take === id))) return;
      entry.selection = id === null ? undefined : { version, id };
      broadcast();
      return;
    }
    const motion = entry.game.motion;
    if (motion && Date.now() < motion.at + sevenMs && motion.moves.some(move => move.kind === "seven")) return;
    if (goals.includes(choice?.goal)) {
      if (!player.isHost || entry.pending || entry.game.phase !== "results") return;
      hub.endThreshold = choice.goal;
      broadcast();
      return;
    }
    if (durations.includes(choice?.seconds)) {
      if (!["results", "finished"].includes(entry.game.phase)) return;
      if (player.isHost) {
        hub.seconds = choice.seconds;
        entry.proposals = [];
      } else {
        const previous = entry.proposals.find(p => p.playerId === player.id);
        entry.proposals = entry.proposals.filter(p => p.playerId !== player.id);
        if (previous?.variant !== choice.seconds && choice.seconds !== hub.seconds)
          entry.proposals.push({ playerId: player.id, variant: choice.seconds });
      }
      broadcast();
      return;
    }
    if (choice === "replay" || goals.includes(choice?.replay)) {
      if (!player.isHost || entry.pending || hub.seatingFriends || entry.game.phase !== "finished" || hub.players.length < 2 ||
          hub.players.some(p => p.waitingForBot || (!p.connected && !p.isBot))) return;
      if (choice !== "replay") hub.endThreshold = choice.replay;
      applyNextOptions(hub);
      drop(hub);
      hub.gameNumber++;
      hub.clockVersion++;
      hub.gameFinished = false;
      delete hub.roundRating;
      delete hub.resultsRound;
      begin(hub);
      return;
    }
    if (request.choice === "next") {
      if (entry.pending || hub.seatingFriends || entry.game.phase !== "results" ||
          hub.players.some(p => p.waitingForBot)) return;
      if (canContinueAlone(hub, player)) seatHubBot(hub, createHubBot(hub, !!hub.tracked));
      const now = Date.now();
      if (!advanceRound(entry.game, hub, now)) return;
      entry.proposals = [];
      applyNextOptions(hub);
      entry.started = now;
      for (const p of hub.players) if (p.accountId && !p.isBot) entry.accounts.set(p.id, p.accountId);
      broadcast();
      return;
    }
    if (choose(entry.game, player.id, request.choice, Date.now())) broadcast();
  }

  return { begin, refresh, drop, action };
}

module.exports = { card7Tables };
