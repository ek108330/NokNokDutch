const test = require("node:test");
const assert = require("node:assert/strict");
const { personalMatches, recordTableRound } = require("./tableSession");
const { groupTableMatches, lastGameMatches, trackTableMatch } = require("../shared/tableSession.ts");

test("Bilan personnel : les manches acquises suivent le siège, même pendant une reconnexion", () => {
  const me = { id: "p" }, other = { id: "q" }, bot = { id: "b", isBot: true };
  const hub = { gameId: "card7", gameNumber: 3, players: [me, other, bot] };
  const scores = new Map([["p",57],["q",12],["b",99]]);
  recordTableRound(hub, 4, scores, ["p"], []);
  me.connected = false;
  recordTableRound(hub, 4, scores, ["p"], []);
  recordTableRound(hub, 5, scores, ["p"], ["p","q"]);
  me.connected = true;
  hub.gameNumber++;
  recordTableRound(hub, 1, new Map([["p",0]]), [], []);
  hub.gameNumber++;
  hub.gameId = "dutch";
  recordTableRound(hub, 1, new Map([["p",-1],["q",21]]), ["p"], []);
  const [seven,dutch] = groupTableMatches(personalMatches(me));
  assert.equal(seven.entries.length,2);
  assert.equal(seven.victories,1);
  assert.equal(seven.completed,1);
  assert.equal(seven.rounds,3);
  assert.equal(seven.roundWins,2);
  assert.equal(seven.points,114);
  assert.equal(dutch.points,-1);
  assert.equal(dutch.completed,0);
  assert.equal(personalMatches(other)[0].points,24);
  assert.deepEqual(personalMatches(bot),[]);
  assert.deepEqual(personalMatches({ ...me }),[]);
});

test("Bilan commun : une partie en cours sans manche terminée ne rapporte aucun point", () => {
  const matches = [];
  trackTableMatch(matches,"nouveau",1);
  trackTableMatch(matches,"nouveau",1);
  const [group] = groupTableMatches(matches);
  assert.equal(group.entries.length,1);
  assert.equal(group.rounds,0);
  assert.equal(group.points,0);
});

test("Le bilan garde toutes les parties du dernier jeu joué, même après un retour et une synchronisation tardive", () => {
  const matches = [];
  assert.deepEqual(lastGameMatches(matches), []);
  const round = { number: 1, points: 18, roundWon: true, finished: true, won: true };
  trackTableMatch(matches, "card7", 1, round);
  trackTableMatch(matches, "dutch", 2);
  assert.deepEqual(lastGameMatches(matches).map(m => m.gameId), ["dutch"]);
  trackTableMatch(matches, "card7", 4, { ...round, points: 13, finished: false, won: false });
  trackTableMatch(matches, "dutch", 3, round);
  const visible = lastGameMatches(matches);
  assert.deepEqual(visible.map(m => m.gameNumber), [1, 4]);
  const [recap] = groupTableMatches(visible);
  assert.equal(recap.gameId, "card7");
  assert.equal(recap.points, 31);
  assert.equal(recap.rounds, 2);
  assert.equal(recap.victories, 1);
  assert.equal(matches.length, 4);
});
