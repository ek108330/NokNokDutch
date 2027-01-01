const test = require("node:test");
const assert = require("node:assert/strict");
const { card7Tables } = require("./card7");

function chooseTurn(hub) {
  const { decision, options, players } = hub.card7;
  const actor = players[decision.seat];
  if (decision.targetCard?.kind === "erase") {
    const target = players.find(p => p.id === options[0]);
    return { targetId: target.id, cardId: target.cards.find(c => c.kind === "number").id };
  }
  if (decision.targetCard?.kind === "swap") {
    const target = players.find(p => p.id === options[0]);
    return { targetId: target.id, give: actor.cards.find(c => c.kind === "number").id,
      take: target.cards.find(c => c.kind === "number").id };
  }
  return options.length ? { targetId: options[0] } : !decision.forced && actor.drawn ? "stop" : "draw";
}

test("Card7 : le choix du premier numéro de Swap est partagé sans prolonger le tour", t => {
  t.mock.timers.enable({ apis:["Date","setTimeout"], now:1000 });
  const players = ["A","B"].map(id => ({ id, connected:true }));
  const hub = { id:"swap", players, gameNumber:1, seconds:15 };
  const tables = card7Tables(() => hub, () => tables.refresh(hub), async () => []);
  tables.begin(hub);
  const { decision, version, players: seats } = hub.card7;
  const actor = seats[decision.seat];
  const other = seats.find(p => p !== actor);
  actor.cards.push({ id:0, kind:"number", value:0 }, { id:1, kind:"half" });
  other.cards.push({ id:2, kind:"number", value:12 }, { id:4, kind:"chance" });
  decision.targetCard = { id:3, kind:"swap" };
  tables.refresh(hub);
  const select = (player, id) => tables.action({ hub, player },
    { hubId:hub.id, gameNumber:1, version, choice:{ swapSelection:id } });
  t.mock.timers.tick(10000);
  select(other, 0);
  select(actor, 1);
  select(actor, 4);
  other.status = "stopped";
  select(actor, 2);
  assert.equal(hub.card7.swapSelection, undefined);
  other.status = "active";
  select(actor, 2);
  assert.equal(hub.card7.swapSelection, 2);
  select(actor, null);
  select(actor, 0);
  assert.equal(hub.card7.swapSelection, 0);
  select(actor, null);
  assert.equal(hub.card7.swapSelection, undefined);
  select(actor, 0);
  assert.equal(hub.card7.version, version);
  assert.equal(hub.card7.decision.deadline, 16000);
  t.mock.timers.tick(5000);
  assert.equal(hub.card7.swapSelection, undefined);
  assert.equal(hub.card7.motion.moves.filter(m => m.kind === "swap").length, 2);
  assert.equal(hub.card7.version, version + 1);
  tables.drop(hub);
});

test("Reynaldo finit sa manche puis garde son cumul et sa réservation pendant trois distributions", t => {
  t.mock.timers.enable({ apis:["Date","setTimeout"], now:1000 });
  const players = ["Kevin","Reynaldo","Lou"].map(id => ({ id, connected:true, isHost:id === "Kevin" }));
  const hub = { id:"retour", players, gameNumber:1, seconds:15, endThreshold:1000, hostId:"Kevin" };
  const tables = card7Tables(() => hub, () => tables.refresh(hub), async () => []);
  tables.begin(hub);
  const [host, absent] = players;
  hub.card7.players.find(p => p.id === absent.id).total = 140;
  absent.connected = false;
  tables.refresh(hub);
  const end = () => {
    for (let i=0; i<4 && hub.card7.decision; i++) t.mock.timers.tick(15000);
    assert.equal(hub.card7.phase,"results");
  };
  end();
  assert.equal(hub.card7.results.find(p => p.id === absent.id).total, 140);
  function next() {
    const req = {hubId:hub.id, gameNumber:1, version:hub.card7.version, choice:"next"};
    tables.action({hub, player:host}, req);
    tables.action({hub, player:host}, req);
    t.mock.timers.tick(2999);
    assert.equal(hub.card7.phase, "results");
    t.mock.timers.tick(1);
  }
  for (let n=2; n<=4; n++) {
    next();
    assert.equal(hub.card7.round, n);
    assert.equal(hub.card7.players.some(p => p.id === absent.id), false);
    assert.equal(hub.card7.reserved.Reynaldo, 140);
    assert.ok(hub.players.includes(absent));
    if (n === 4) {
      absent.connected = true;
      tables.refresh(hub);
      assert.equal(hub.card7.players.some(p => p.id === absent.id), false);
    }
    end();
    assert.equal(hub.card7.results.some(p => p.id === absent.id), false);
  }
  next();
  assert.equal(hub.card7.players.find(p => p.id === absent.id).total, 140);
  tables.drop(hub);
});

test("Card7 : seul l’hôte relance après enregistrement et les commandes de la première partie expirent", async t => {
  t.mock.timers.enable({ apis:["Date","setTimeout"], now:1000 });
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
    const { decision, saving } = hub.card7;
    if (saving) await new Promise(resolve => setImmediate(resolve));
    else if (!decision) { action(players[0], "next"); t.mock.timers.tick(3000); }
    else action(players.find(p => p.id === hub.card7.players[decision.seat].id), chooseTurn(hub));
  }
  assert.equal(hub.card7.phase, "finished");
  action(players[0], "replay");
  assert.equal(hub.gameNumber, 8);
  await new Promise(resolve => setImmediate(resolve));
  action(players[1], "replay");
  assert.equal(hub.gameNumber, 8);
  action(players[0], "replay");
  t.mock.timers.tick(3000);
  assert.equal(hub.gameNumber, 9);
  assert.equal(hub.card7.round, 1);
  assert.deepEqual(hub.card7.players.map(p => [p.id,p.total]).sort(), [["A",0],["B",0]]);
  assert.ok(saved.length && saved.every(row => row.match === "room:8"));
  assert.deepEqual([hub.seconds,hub.endThreshold,hub.isPrivate,hub.botDifficulty], [45,100,true,"expert"]);
  assert.ok(!hub.roundRating && !hub.resultsRound && !hub.gameFinished);
  const { decision, options, version } = hub.card7;
  action(players.find(p => p.id === hub.card7.players[decision.seat].id), options.length ? { targetId: options[0] } : "stop", 8);
  assert.equal(hub.card7.version, version);
  tables.drop(hub);
});

test("Card7 ouvre le lancement aux invités à 30 secondes et refuse un second lancement", t => {
  t.mock.timers.enable({ apis: ["Date","setTimeout"], now: 1000 });
  const players = ["A","B"].map((id,i) => ({ id, isHost: !i, connected: true }));
  const hub = { id: "room", players, gameNumber: 1 };
  const tables = card7Tables(() => hub, () => tables.refresh(hub), async () => []);
  tables.begin(hub);
  for (let i=0; i<100 && hub.card7.decision; i++) {
    const { decision, version } = hub.card7;
    const player = players.find(p => p.id === hub.card7.players[decision.seat].id);
    const choice = chooseTurn(hub);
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
  t.mock.timers.tick(3000);
  assert.equal(hub.card7.version, request.version+1);
  assert.equal(hub.card7.round,2);
  assert.equal(hub.card7.decision.deadline,79000);
  assert.equal(hub.botDifficulty,"expert");
  assert.equal(hub.isPrivate,true);
  tables.drop(hub);
});
