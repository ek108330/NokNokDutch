const { table, deal, act, expire, view } = require("./presidentGame");
const { countdown } = require("./countdown");

const { maskCard7, applyNextOptions } = require("./hubManager");
const { dealAnonymousProfiles } = require("../client/src/game/anonymousProfiles.ts");
function presidentTables(getHub, broadcast, send, record, replaceBots) {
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
    applyNextOptions(hub);
    if (hub.isAnonymous) {
      g.aliases = dealAnonymousProfiles(hub.players, g.aliases);
      maskCard7(hub, g.aliases);
    }
    delete hub.resultsRound;
    deal(g, hub.players, hub.presidentOptions, hub.botDifficulty);
    g.exchangeVersion = g.version;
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
      if (hub.players.some(p => p.waitingForBot)) void replaceBots(hub);
    }
    broadcast();
  }

  function hand(hub, player) {
    const g = games.get(hub);
    const seat = g?.seats.find(p => p.id === player.id);
    if (!seat || player.isBot || !player.connected) return;
    const inTransit = g.phase === "transfer" && seat.received;
    const cards = inTransit ? seat.hand.filter(c => !inTransit.includes(c)) : seat.hand;
    const received = g.phase === "play" && Date.now() < g.receivedUntil ? seat.received : undefined;
    send(player, { hubId: hub.id, version: g.version, cards, given: seat.given, received });
  }

  function refresh(hub) {
    const g = games.get(hub);
    if (!g) return;
    clearTimeout(g.timer);
    const now = Date.now();
    const paused = hub.hostPause || hub.manualPause || !hub.players.some(p => !p.isBot && p.connected);
    if (paused) g.pausedAt ??= now;
    else if (g.pausedAt !== undefined) {
      const delay = now - g.pausedAt;
      if (g.deadline) g.deadline += delay;
      g.started += delay;
      if (g.receivedUntil) g.receivedUntil += delay;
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
    // Independent secret selections may arrive from the same exchange snapshot.
    const concurrentGift = g?.phase === "exchange" && request?.choice?.type === "give" &&
      Number.isInteger(request.version) && request.version >= g.exchangeVersion && request.version < g.version;
    if (!g || request?.hubId !== hub.id || request.gameNumber !== hub.gameNumber ||
        (request.version !== g.version && !concurrentGift) || !player.connected || hub.hostPause || hub.manualPause ||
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
module.exports = { presidentTables };
