const { trackTableMatch } = require("../shared/tableSession.ts");

// Each new admission creates a distinct seat object, even when reusing a return token.
// Retain personal totals across reconnects, bot replacements and game changes.
const visits = new WeakMap();

function recordTableRound(hub, number, scores, roundWinners, winners) {
  for (const player of hub.players) {
    if (player.isBot || player.waitingForBot || !scores.has(player.id)) continue;
    const matches = visits.get(player) ?? [];
    trackTableMatch(matches, hub.gameId ?? "dutch", hub.gameNumber, {
      number, points: scores.get(player.id), roundWon: roundWinners.includes(player.id),
      finished: winners.length > 0, won: winners.includes(player.id),
    });
    visits.set(player, matches);
  }
}

function personalMatches(player) {
  return visits.get(player) ?? [];
}

module.exports = { recordTableRound, personalMatches };
