const { table, deal, act, expire, view } = require("./presidentGame");
const { countdown } = require("./countdown");

const allowed = account => account?.handle?.toLowerCase() === "kevin";
function presidentTables(getHub, broadcast, send, record) {
  const games = new WeakMap();
  function drop(hub) {
    clearTimeout(games.get(hub)?.timer);
    games.delete(hub);
    delete hub.president;
    if (hub.gameId === "president") delete hub.authoritative;
  }

  function begin(hub) {
    const g = games.get(hub) ?? table();
    games.set(hub, g);
    hub.authoritative = hub.gameStarted = true;
    hub.botDifficulty = hub.nextOptions?.botDifficulty ?? hub.botDifficulty;
    delete hub.nextOptions;
    delete hub.resultsRound;
    deal(g, hub.players, hub.presidentOptions, hub.botDifficulty);
    broadcast();
  }

  function save(hub, g) {
    g.saving = true;
    g.saveError = false;
    record(hub, g).catch(error => {
      console.error("Enregistrement Président", error.name);
      g.saveError = true;
    }).finally(() => {
      g.saving = false;
      if (getHub(hub.id) === hub && g === games.get(hub)) broadcast();
    });
  }

  function changed(hub, g) {
    if (g.phase === "results") {
      hub.resultsRound = g.round;
      save(hub, g);
    }
    broadcast();
  }

  function hand(hub, player) {
    const g = games.get(hub);
    const seat = g?.seats.find(p => p.id === player.id);
    if (!seat || player.isBot || !player.connected) return;
    send(player, { hubId: hub.id, version: g.version, cards: seat.hand,
      given: seat.given, received: seat.received });
  }

  function refresh(hub) {
    const g = games.get(hub);
    if (!g) return;
    clearTimeout(g.timer);
    const now = Date.now();
    const paused = hub.hostPause || hub.manualPause || !hub.players.some(p => !p.isBot && p.connected);
    if (paused) g.pausedAt ??= now;
    else if (g.pausedAt !== undefined) {
      if (g.deadline) g.deadline += now - g.pausedAt;
      delete g.pausedAt;
    }
    hub.president = view(g);
    for (const p of hub.players) hand(hub, p);
    if (!g.deadline || paused) return;
    g.timer = setTimeout(() => {
      if (getHub(hub.id) !== hub || games.get(hub) !== g || hub.manualPause || hub.hostPause) return;
      if (expire(g)) changed(hub, g);
      else refresh(hub);
    }, Math.max(1, g.deadline - now)).unref();
  }

  function action({ hub, player }, request) {
    const g = games.get(hub);
    if (!g || request?.hubId !== hub.id || request.gameNumber !== hub.gameNumber ||
        request.version !== g.version || !player.connected || hub.hostPause || hub.manualPause ||
        hub.countdownAt || hub.gameFinished || g.saving) return;
    const choice = request.choice;
    if (g.phase === "results" && player.isHost) {
      if (choice?.type === "retry" && g.saveError) {
        save(hub, g);
        broadcast();
      } else if (choice?.type === "next" && !g.saveError && hub.players.length >= 2)
        countdown(hub, getHub, broadcast, () => begin(hub));
      else if (choice?.type === "finish" && !g.saveError) {
        hub.gameFinished = true;
        broadcast();
      }
    } else if (act(g, player.id, choice)) changed(hub, g);
  }
  return { action, drop, begin, refresh, hand };
}
module.exports = { allowed, presidentTables };
