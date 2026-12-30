const test = require("node:test");
const assert = require("node:assert/strict");
const { card7Tables } = require("./card7");

function firstTarget(view) {
  const targetId = view.options[0];
  const target = view.players.find(p => p.id === targetId);
  return view.decision.targetCard.kind === "erase" ?
    { targetId, cardId: target.cards.find(c => c.kind === "number").id } : { targetId };
}

test("Card7 : seul l’hôte relance après enregistrement et les commandes de la première partie expirent", async () => {
  const players = ["A","B"].map((id,i) => ({ id, accountId: id, isHost: !i, connected: true }));
  const hub = { id: "room", players, gameNumber: 8, clockVersion: 1, seconds: 45, endThreshold: 100,
    isPrivate: true, botDifficulty: "expert" };
  const saved = [];
  const tables = card7Tables(() => hub, () => tables.refresh(hub), async payload => {
    saved.push(payload);
    return [];
  });
  const action = (player, choice, gameNumber = hub.gameNumber) => tables.action({ player, hub },
    { hubId: hub.id, version: hub.card7.version, gameNumber, choice });
  tables.begin(hub);
  action(players[0], "replay");
  assert.equal(hub.gameNumber, 8);
  for (let i=0; i<500 && !hub.gameFinished; i++) {
    const { decision, options, saving } = hub.card7;
    if (saving) await new Promise(resolve => setImmediate(resolve));
    else if (!decision) action(players[0], "next");
    else action(players[decision.seat], options.length ? firstTarget(hub.card7) : !decision.forced && hub.card7.players[decision.seat].drawn ? "stop" : "draw");
  }
  assert.equal(hub.card7.phase, "finished");
  action(players[0], "replay");
  assert.equal(hub.gameNumber, 8);
  await new Promise(resolve => setImmediate(resolve));
  action(players[1], "replay");
  assert.equal(hub.gameNumber, 8);
  action(players[0], "replay");
  assert.equal(hub.gameNumber, 9);
  assert.equal(hub.card7.round, 1);
  assert.deepEqual(hub.card7.players.map(p => [p.id,p.total]), [["A",0],["B",0]]);
  assert.ok(saved.length && saved.every(row => row.match === "room:8"));
  assert.deepEqual([hub.seconds,hub.endThreshold,hub.isPrivate,hub.botDifficulty], [45,100,true,"expert"]);
  assert.ok(!hub.roundRating && !hub.resultsRound && !hub.gameFinished);
  const { decision, options, version } = hub.card7;
  action(players[decision.seat], options.length ? firstTarget(hub.card7) : "stop", 8);
  assert.equal(hub.card7.version, version);
  tables.drop(hub);
});

test("Card7 ouvre le lancement aux invités à 30 secondes et refuse un second lancement", t => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const players = ["A","B"].map((id,i) => ({ id, isHost: !i, connected: true }));
  const hub = { id: "room", players, gameNumber: 1 };
  const tables = card7Tables(() => hub, () => tables.refresh(hub), async () => []);
  tables.begin(hub);
  for (let i=0; i<100 && hub.card7.decision; i++) {
    const { decision, version, options } = hub.card7;
    const player = players[decision.seat];
    const choice = options.length ? firstTarget(hub.card7) : !decision.forced && hub.card7.players[decision.seat].drawn ? "stop" : "draw";
    tables.action({ hub, player }, { version, hubId: hub.id, gameNumber: 1, choice });
  }
  const request = { version: hub.card7.version, hubId: hub.id, gameNumber: 1, choice: "next" };
  tables.action({hub, player:players[1]}, {...request, choice:{goal:300}});
  assert.equal(hub.endThreshold, undefined);
  tables.action({hub, player:players[0]}, {...request, choice:{goal:300}});
  assert.equal(hub.endThreshold, 300);
  tables.action({hub, player:players[1]}, {...request, choice:{seconds:45}});
  assert.deepEqual(hub.card7.proposals,[{playerId:"B",variant:45}]);
  tables.action({hub, player:players[0]}, {...request, choice:{seconds:45}});
  assert.deepEqual(hub.card7.proposals,[]);
  hub.nextOptions = { botDifficulty:"expert", isPrivate:true };
  t.mock.timers.tick(29999);
  tables.action({ hub, player: players[1] }, request);
  assert.equal(hub.card7.phase,"results");
  t.mock.timers.tick(1);
  tables.action({ hub, player: players[1] }, request);
  tables.action({ hub, player: players[0] }, request);
  assert.equal(hub.card7.version, request.version+1);
  assert.equal(hub.card7.round,2);
  assert.equal(hub.card7.decision.deadline,76000);
  assert.equal(hub.botDifficulty,"expert");
  assert.equal(hub.isPrivate,true);
  tables.drop(hub);
});
