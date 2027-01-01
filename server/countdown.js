const { roundStartMs } = require("../shared/roundTiming.json");
const { canDeal } = require("../shared/participants.ts");
const launches = new WeakMap();

function cancelCountdown(hub) {
  const launch = launches.get(hub);
  if (!launch) return;
  clearTimeout(launch.timer);
  launches.delete(hub);
  delete hub.countdownAt;
  launch.cancel?.();
}

function countdown(hub, getHub, broadcast, deal, cancel) {
  const host = hub.players.find(p => p.isHost);
  if (launches.has(hub) || !host?.connected || hub.manualPause || hub.hostPause || hub.seatingFriends ||
      !canDeal(hub.players) || hub.players.some(p => p.waitingForBot)) return false;
  const game = hub.gameNumber;
  const launch = { cancel };
  launches.set(hub, launch);
  hub.countdownAt = Date.now() + roundStartMs;
  launch.timer = setTimeout(() => {
    if (launches.get(hub) !== launch || getHub(hub.id) !== hub) return;
    if (game !== hub.gameNumber || !host.connected || !host.isHost || (hub.hostId && hub.hostId !== host.id) ||
        hub.hostPause || hub.manualPause || hub.seatingFriends || !canDeal(hub.players)) {
      cancelCountdown(hub);
      broadcast();
      return;
    }
    launches.delete(hub);
    delete hub.countdownAt;
    deal();
  }, roundStartMs).unref();
  broadcast();
  return true;
}

module.exports = { countdown, cancelCountdown };
