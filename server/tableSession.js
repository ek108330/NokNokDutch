const { trackTableMatch } = require("../shared/tableSession.ts");
const { card7Round } = require("../shared/card7/session.ts");
const { sameVisit } = require("../shared/participants.ts");

// Each new admission creates a distinct seat object, even when reusing a return token.
// Retain personal totals across reconnects, bot replacements and game changes.
const visits = new WeakMap();

function recordTableRound(hub, number, scores, roundWinners, winners, rows) {
  for (const player of hub.players) {
    if (player.isBot || player.waitingForBot || !scores.has(player.id)) continue;
    if (hub.roundMembers && !hub.roundMembers.some(p => sameVisit(p, player))) continue;
    const matches = visits.get(player) ?? [];
    const row = rows?.find(r => r.id === player.id);
    trackTableMatch(matches, hub.gameId ?? "dutch", hub.gameNumber, {
      card7: row && card7Round(row, rows, hub.players),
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
