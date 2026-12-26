const { createCard7, project, automatic, choose } = require("../shared/card7/view.ts");
const { leave } = require("../shared/card7/engine.ts");

function card7Tables(getHub, broadcast) {
  const games = new WeakMap();

  function drop(hub) {
    clearTimeout(games.get(hub)?.timer);
    games.delete(hub);
    delete hub.card7;
    delete hub.authoritative;
  }

  function refresh(hub) {
    const entry = games.get(hub);
    if (!entry || entry.number !== hub.gameNumber) return;
    const { game } = entry;
    const now = Date.now();
    for (const player of game.players) {
      if (!hub.players.some(member => member.id === player.id)) leave(game, player.id, now, Math.random);
    }
    const paused = hub.hostPause || hub.manualPause;
    if (paused) {
      entry.pausedAt ??= now;
      clearTimeout(entry.timer);
      entry.timer = null;
    } else if (entry.pausedAt !== undefined) {
      if (game.decision) game.decision.deadline += now - entry.pausedAt;
      delete entry.pausedAt;
    }
    hub.card7 = project(game);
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
    }, bot ? 1100 : Math.max(1, game.decision.deadline - now)).unref();
  }

  function begin(hub) {
    const game = createCard7(hub, Date.now());
    games.set(hub, { game, number: hub.gameNumber });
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
        (request.choice === "next" && !player.isHost)) return;
    if (choose(entry.game, player.id, request.choice, Date.now())) broadcast();
  }

  return { begin, refresh, drop, action };
}

module.exports = { card7Tables };
