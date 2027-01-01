const catalog = require("../shared/games.json");
const { DEFAULT_BOT_DIFFICULTY } = require("../shared/botDifficulty.ts");

const modules = {
  card7: {
    defaults: () => ({ ...modules.dutch.defaults(), endThreshold: 200, seconds: 30 }),
  },
  dutch: {
    gameplay: require("./hubGameplay"),
    defaults: () => ({
      botDifficulty: DEFAULT_BOT_DIFFICULTY,
      variants: { sixCards: false, infinitePose: false, plusMinusOne: false, jokerPlus: false },
      endThreshold: 100,
    }),
  },
};
const gameModules = new Map(catalog.map(({ id }) => {
  if (!Object.hasOwn(modules, id)) throw new Error("Module indisponible : " + id);
  return [id, modules[id]];
}));

// Private pilot, deliberately absent from the public catalogue.
gameModules.set("president", {
  defaults: () => ({ ...modules.dutch.defaults(), endThreshold: null, seconds: 30, isPrivate: true,
    presidentOptions: { exchanges: true, jokers: false, doubleDeck: false } }),
});

function canChangeGame({ hub, player }, request, registry) {
  if (!player.isHost || !player.connected || hub.tournamentId || hub.hostPause || hub.countdownAt || hub.restartAt ||
      hub.id !== request?.hubId || hub.gameNumber !== request.gameNumber ||
      !registry.has(request.gameId) || hub.gameId === request.gameId ||
      hub.players.length > 6 || hub.players.some(member => member.waitingForBot)) return false;
  if (hub.gameId === "card7" && hub.gameStarted && !hub.gameFinished && hub.players.some(p => !p.isHost && !p.isBot)) return false;
  return !hub.gameStarted || hub.gameFinished ||
    (hub.resultsRound !== undefined && hub.resultsRound === request.roundNumber && hub.startingRound === undefined);
}

module.exports = { gameModules, canChangeGame };
