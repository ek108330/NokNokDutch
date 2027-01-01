const assert = require("node:assert/strict");
const test = require("node:test");
const { countdown, cancelCountdown } = require("./countdown");
const { available, entryScore } = require("../shared/participants.ts");
const { idleDeadline, disconnectPlayer, resumeHub, findPlayerHub, transferDisconnectedHost, joinHub, createHub,
  getHub, deleteHub, removeHubGuest, addHubBot, chooseNextThreshold, getPublicHub } = require("./hubManager");
const { card7Tables } = require("./card7");

function table(t) {
  const { hub: publicHub, session: admin } = createHub("host", "Alice", "alice");
  const hub = getHub(publicHub.id);
  t.after(() => deleteHub(hub));
  const { session: guest } = joinHub(hub.id, "guest", "Bob", "bob");
  return { hub, admin, guest };
}

test("un Hub inactif conserve le même délai après un départ mixte et repart à zéro au retour", () => {
  for (const withBot of [true, false]) {
    const delay = withBot ? 60000 : 900000;
    const human = { connected: false };
    const hub = { players: [human, ...(withBot ? [{ isBot: true, connected: true }] : [])] };
    assert.equal(idleDeadline(hub, 1000), 1000 + delay);
    assert.equal(idleDeadline(hub, 50000), 1000 + delay);
    human.connected = true;
    assert.equal(idleDeadline(hub, 51000), undefined);
    assert.equal(idleDeadline(hub, 1000000), undefined);
    human.connected = false;
    assert.equal(idleDeadline(hub, 1001000), 1001000 + delay);
    hub.players.shift();
    assert.equal(idleDeadline(hub, 1002000), 1002000);
  }
});

test("l’hôte absent est remplacé à 30 s, même par un spectateur, et la pause volontaire reste", t => {
  const { hub, admin, guest } = table(t);
  addHubBot("host", hub.id);
  hub.gameStarted = hub.authoritative = true;
  hub.manualPause = { startedAt: 500, resumeAt: 2500 };
  disconnectPlayer("host", 1000);
  assert.equal(transferDisconnectedHost(hub, 30999), undefined);
  assert.equal(transferDisconnectedHost(hub, 31000, undefined, [admin.playerId, hub.players.at(-1).id]).id, guest.playerId);
  assert.deepEqual(hub.manualPause, { startedAt: 500 });
  assert.equal(hub.hostPause, null);
  assert.equal(resumeHub("host2", admin, 32000, "alice").session.isHost, false);
  assert.equal(removeHubGuest("host2", hub.id, guest.playerId), null);
});

test("un humain revenant après 50 s récupère les droits en l’absence de successeur", t => {
  const { hub, guest } = table(t);
  addHubBot("host", hub.id);
  hub.gameStarted = hub.authoritative = true;
  disconnectPlayer("guest", 500);
  disconnectPlayer("host", 1000);
  assert.equal(transferDisconnectedHost(hub, 31000), undefined);
  assert.equal(idleDeadline(hub, 1000), 61000);
  assert.ok(resumeHub("guest2", guest, 51000, "bob"));
  assert.equal(transferDisconnectedHost(hub, 51000).id, guest.playerId);
  assert.equal(idleDeadline(hub, 51000), undefined);
});

test("reprise à table pleine, anciennes connexions et ancien retrait ne reprennent pas la main", t => {
  const { hub, guest } = table(t);
  while (hub.players.length < hub.maxPlayers) assert.ok(addHubBot("host", hub.id));
  hub.authoritative = hub.gameStarted = true;
  const second = resumeHub("tab2", guest, 1000, "bob");
  assert.equal(second.previousSocketId, "guest");
  assert.ok(resumeHub("tab2", guest, 1001, "bob"));
  assert.equal(disconnectPlayer("guest"), null);
  assert.equal(resumeHub("tab1", guest, 1002, "bob"), null);
  assert.equal(findPlayerHub("tab2").player.id, guest.playerId);
  disconnectPlayer("tab2");
  assert.equal(resumeHub("tab1", guest, 1003, "bob"), null);
  assert.ok(resumeHub("tab3", second.session, 1004, "bob"));
  disconnectPlayer("tab3");
  assert.ok(removeHubGuest("host", hub.id, guest.playerId));
  const back = joinHub(hub.id, "tab4", "Bob", "bob");
  assert.equal(back.session.playerId, guest.playerId);
  assert.equal(removeHubGuest("host", hub.id, guest.playerId, 1, true), null);
  assert.ok(removeHubGuest("host", hub.id, guest.playerId, 2, true));
  assert.equal(findPlayerHub("tab4"), null);
});

test("le décompte verrouille les commandes et revalide présence et hôte avant la donne", t => {
  t.mock.timers.enable({ apis:["Date","setTimeout"], now:1000 });
  const { hub } = table(t);
  const rounds = [];
  const begin = () => countdown(hub, getHub, () => {}, () => rounds.push(hub.players.filter(available).map(p => p.pseudo)));
  assert.equal(begin(), true);
  assert.equal(begin(), false);
  t.mock.timers.tick(2999);
  hub.players[1].connected = false;
  t.mock.timers.tick(1);
  assert.equal(hub.countdownAt, undefined);
  assert.deepEqual(rounds, []);
  hub.players[1].connected = true;
  begin();
  joinHub(hub.id, "third", "Chloe", "chloe");
  t.mock.timers.tick(3000);
  assert.deepEqual(rounds, [["Alice", "Bob", "Chloe"]]);
  begin();
  disconnectPlayer("host");
  cancelCountdown(hub);
  t.mock.timers.tick(3000);
  assert.equal(rounds.length, 1);
});

test("le seuil de la partie suivante est partagé sans altérer celui du résultat", t => {
  const { hub } = table(t);
  hub.gameStarted = hub.gameFinished = true;
  const option = { hubId: hub.id, gameNumber: hub.gameNumber, value: null };
  assert.equal(chooseNextThreshold("guest", option), false);
  assert.equal(chooseNextThreshold("host", option), true);
  assert.equal(getPublicHub(hub).nextEndThreshold, null);
  assert.equal(hub.endThreshold, 100);
  hub.restartAt = 123;
  assert.equal(chooseNextThreshold("host", { ...option, value: 500 }), false);
  assert.equal(hub.nextEndThreshold, null);
});

test("Card7 alterne les manches anonymes, révèle les résultats et renouvelle les profils", t => {
  t.mock.timers.enable({ apis:["Date","setTimeout"], now:1000 });
  const { hub } = table(t);
  const [host, guest] = hub.players;
  Object.assign(hub, { gameId:"card7", seconds:15, endThreshold:1000 });
  const tables = card7Tables(getHub, () => tables.refresh(hub), async () => []);
  for (const p of hub.players) delete p.accountId;
  tables.begin(hub);
  let previous;
  for (const anonymous of [false,true,false,true,true]) {
    if (hub.card7.phase === "results") {
      hub.nextOptions = { isAnonymous:anonymous };
      tables.action({hub, player:host}, {hubId:hub.id, gameNumber:hub.gameNumber, version:hub.card7.version, choice:"next"});
      t.mock.timers.tick(3000);
    }
    const view = getPublicHub(hub);
    const alias = view.players.find(p => p.id === guest.id);
    assert.equal(alias.pseudo !== guest.pseudo, anonymous);
    assert.equal(view.card7.players[0].total === undefined, anonymous);
    guest.connected = false;
    tables.refresh(hub);
    guest.connected = true;
    tables.refresh(hub);
    assert.equal(getPublicHub(hub).players.find(p => p.id === guest.id).pseudo, alias.pseudo);
    if (anonymous) {
      assert.notEqual(alias.pseudo, previous?.pseudo);
      assert.notEqual(alias.avatarStyle, previous?.avatarStyle);
      previous = alias;
    }
    for (let turn=0; turn<3 && hub.card7.decision; turn++) t.mock.timers.tick(15000);
    assert.equal(hub.card7.phase, "results");
    assert.equal(getPublicHub(hub).players[1].pseudo, guest.pseudo);
  }
  tables.drop(hub);
});

test("une arrivée groupée partage un seul cumul initial quel que soit le signe du pire score", () => {
  for (const value of [-30, 0, 30]) {
    const start = entryScore([value, value + 5], Math.min);
    assert.deepEqual([start(), start(value - 2), start(), start(value + 2)], [value, value - 2, value, value]);
  }
  assert.equal(entryScore([9, 14], Math.max)(18), 18);
});
