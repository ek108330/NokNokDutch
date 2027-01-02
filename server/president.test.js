const test = require("node:test");
const assert = require("node:assert/strict");
const { table, deal, act, expire, view, choices, botGift } = require("./presidentGame");
const { legal, rank, ordered, moves } = require("../shared/president.ts");
const players = n => Array.from({ length: n }, (_, i) => ({ id: "" + i, pseudo: "J" + i }));
function start(...hands) {
  const g = table();
  deal(g, players(hands.length), {}, "easy", 1, n => n - 1);
  hands.forEach((h,i) => { g.seats[i].hand = ordered(h); });
  return g;
}
function play(g, cards, value = rank(cards[0])) {
  assert.equal(act(g, g.seats[g.turn].id, { type: "play", cards, value }, 2), true);
}
function pass(g) {
  assert.ok(act(g, g.seats[g.turn].id, { type: "pass" }, 3));
}
test("Président public, invités, accès privé et amis suivent les règles communes", () => {
  const { createHub, getHub, getAllHubs, joinHub, updateHubSettings, deleteHub } = require("./hubManager");
  const { hub: { id } } = createHub("host", "Alice", "a", true, undefined, undefined, {gameId:"president"});
  try {
    assert.ok(getAllHubs().some(h => h.id === id && !h.isPrivate));
    assert.ok(joinHub(id, "guest", "Invité"));
    assert.ok(!updateHubSettings("guest", {isPrivate:true}));
    assert.ok(updateHubSettings("host", {isPrivate:true}).isPrivate);
    assert.ok(!joinHub(id, "other", "Bob", "b"));
    assert.ok(updateHubSettings("host", {isPrivate:false, isFriendsOnly:true}).isFriendsOnly);
    assert.ok(!joinHub(id, "other", "Bob", "b"));
    assert.ok(joinHub(id, "other", "Bob", "b", undefined, undefined, false, undefined, getHub(id).hostId));
  } finally { deleteHub(getHub(id)); }
});
test("distribution égale, reliquat secret, main privée, sélection sans doublons", () => {
  for (let n = 2; n <= 6; n++) for (const doubleDeck of [true,false]) for (const jokers of [true,false]) {
    const g = table();
    deal(g, players(n), { doubleDeck, jokers }, "easy");
    const size = Math.floor((jokers ? 54 : 52) * (doubleDeck ? 2 : 1) / n);
    assert.ok(g.seats.every(p => p.hand.length === size));
    assert.equal(new Set(g.seats.flatMap(p => p.hand)).size, n * size);
    assert.ok(!JSON.stringify(view(g)).includes("hand"));
  }
  const g = start([1, 2], [4, 5]);
  for (const cards of [[1,1],[4],[]]) assert.ok(!act(g,"0",{type:"play",value:0,cards},2));
  assert.ok(!act(g,"0",{type:"pass"},2));
});
test("révolution immédiate, contre-révolution et fermeture après inversion", () => {
  const g = start([48,49,50,51,9],[8,10,11,52,16],[42,43]);
  play(g,[48,49,50,51]);
  assert.ok(g.reversed && g.pile.length);
  assert.ok(!legal({ cards:[52], value:0 }, undefined, true, false));
  assert.ok(legal({ cards:[52], value:12 }, undefined, true, false));
  play(g,[8,10,11,52]);
  assert.ok(!g.reversed);
  const h = start([0,1,2,3,12],[4,5]);
  play(h,[0,1,2,3]);
  assert.ok(h.reversed && !h.pile.length);
  assert.equal(h.turn,0);
  const k = start([8,9,10,11,52,12],[15]);
  play(k,[8,9,10,11,52]);
  assert.ok(!k.reversed);
});
test("saut, contre par joker, décliner un saut sans passer, dernier actif", () => {
  const g = start([4,8],[5,11],[52,17]);
  play(g,[4]); play(g,[5]);
  assert.equal(g.deadline,5002);
  assert.ok(!act(g,"2",{type:"play",value:4,cards:[17]},3));
  play(g,[52],1);
  assert.equal(g.seats[2].counts[9],1);
  pass(g);
  assert.ok(!g.seats[0].passed);
  pass(g); pass(g);
  assert.equal(g.turn,0);
  assert.equal(g.pile.length,2);
  pass(g);
  assert.equal(g.turn,2);
  assert.ok(!g.pile.length && !g.seats.some(p => p.passed));
});
test("dernier pénalisé classé dernier et barème à six", () => {
  const g = start([48],[49],[0],[4],[8],[12]);
  play(g,[48]); play(g,[49]); play(g,[0]); play(g,[4]); play(g,[8]);
  assert.deepEqual(g.results.map(r => r.id), ["2","3","4","5","0","1"]);
  assert.deepEqual(g.results.map(r => r.score), [6,4,3,2,1,0]);
  deal(g, players(6), { exchanges:true }, "easy", 5);
  assert.equal(g.seats[g.turn].id,"1");
  assert.deepEqual(g.transfers.map(t => t.count), [2,2,1,1]);
  assert.ok(!JSON.stringify(view(g)).includes("given"));
  const low = g.seats[g.turn];
  const high = g.seats.find(s => s.id === "2");
  const best = low.hand.slice(0,2);
  const own = high.hand.slice(-2);
  assert.ok(act(g,"2",{type:"give",cards:own},10));
  assert.ok(!high.received);
  expire(g,30005);
  assert.equal(g.deadline,33605);
  assert.equal(g.phase,"transfer");
  assert.deepEqual(high.received,best);
  assert.deepEqual(low.received,own);
  assert.ok(expire(g,33605));
  assert.equal(view(g).receivedUntil,38605);
  assert.ok(g.seats.every(s => s.hand.length === 8));
});
test("passage automatique à 3 s, ouverture au plus faible, inactivité décroissante", () => {
  const g = start([4,5,12,16,20,24],[0,2,3,8]);
  expire(g,g.deadline);
  assert.equal(g.pile[0].cards.length,2);
  assert.equal(g.deadline,33001);
  expire(g,g.deadline);
  assert.equal(g.deadline,36001);
  expire(g,g.deadline);
  assert.equal(g.deadline,56001);
  assert.deepEqual(botGift([0,1,2,4,48],1,"expert"),[4]);
});
test("un bot attend une seconde entière à chaque tour, même après une clôture ou un saut", () => {
  const g = table();
  deal(g, players(2).map(p => ({ ...p, isBot:true })), {}, "easy", 500, n => n-1);
  g.seats[0].hand = [48,49,50];
  assert.equal(g.deadline,1500);
  assert.equal(expire(g,1499),false);
  assert.ok(expire(g,1500));
  assert.equal(g.closed.value,12);
  assert.equal(g.turn,0);
  assert.equal(g.deadline,2500);
  assert.equal(expire(g,2499),false);
  assert.ok(expire(g,2500));
  const h = start([0,8],[1,4]);
  h.seats[0].isBot = true;
  play(h,[0]);
  play(h,[1]);
  assert.ok(h.skipped);
  assert.equal(h.deadline,1002);
  assert.equal(expire(h,1001),false);
  assert.ok(expire(h,1002));
  assert.equal(h.turn,1);
  assert.equal(h.deadline,31002);
});

test("manches complètes de 2 à 6 bots, sans blocage, toutes variantes", () => {
  for (const difficulty of ["beginner","easy","standard-v2","expert"]) for (let n=2; n<=6; n++) {
    const g = table();
    for (let i=0; i<5; i++) {
      deal(g, players(n).map(p=>({...p,isBot:true})), { exchanges:true, doubleDeck:!!(i&1), jokers:!!(i&2) }, difficulty);
      let steps = 0;
      while (g.phase !== "results") {
        assert.ok(++steps < 900);
        if (!g.pile.length && g.phase === "play") assert.ok(choices(g).length);
        assert.ok(expire(g,g.deadline));
      }
      assert.equal(new Set(g.results.map(r=>r.id)).size,n);
      assert.equal(g.results.reduce((sum,r)=>sum+r.score,0),n*(n-1)/2+1);
    }
  }
});

test("les quatre 3 inversent puis pénalisent, un groupe de huit rétablit l’ordre avec deux jeux", () => {
  const g = start([0,1,2,3],[8],[9]);
  play(g,[0,1,2,3]);
  assert.ok(g.reversed);
  assert.equal(g.turn,1);
  play(g,[8]);
  assert.equal(g.results.at(-1).id,"0");
  assert.ok(g.results.at(-1).penalty);
  assert.equal(g.seats[0].counts[13],0);
  const h = start([4,5,6,7,9],[8,10,11,52]);
  play(h,[4,5,6,7]);
  assert.ok(h.reversed);
  assert.ok(!act(h,"1",{type:"play",cards:[8,10,11,52],value:2},4));
  const k = start([4,5,6,7,58,59,60,61,40],[0,1,2,3,54,55,56,57,9]);
  k.revolution = 8;
  play(k,[4,5,6,7,58,59,60,61]);
  assert.ok(k.reversed);
  play(k,[0,1,2,3,54,55,56,57]);
  assert.ok(!k.reversed);
});

test("passage de trois à quatre puis retour du dernier dans la limite de deux manches", () => {
  const g = start([0],[4],[8]);
  play(g,[0]); play(g,[4]);
  const options = { exchanges:true };
  deal(g,players(4),options,"easy");
  assert.deepEqual(g.transfers.map(t=>t.count),[1,1]);
  assert.equal(g.seats.find(p=>p.id==="3").role,2);
  g.results = [0,1,3,4].map((role,i)=>({id:String(i),role}));
  deal(g,players(3),options,"easy");
  assert.equal(g.seats[g.turn].id,"2");
  g.results = [0,2,4].map((role,i)=>({id:String(i),role}));
  deal(g,players(4),options,"easy");
  assert.equal(g.seats[g.turn].id,"3");
  assert.equal(g.seats.find(p=>p.id==="2").role,3);
  assert.deepEqual(g.transfers.map(t=>t.count),[2,2,1,1]);
  g.absences.set("4",{role:4, round:g.round-3});
  g.results = [0,1,3,4].map((role,i)=>({id:String(i),role}));
  deal(g,players(5),options,"easy");
  assert.equal(g.seats.find(p=>p.id==="4").role,2);
});

test("cinq présidences consécutives, une médaille Dictateur et un seul retour gagnant", () => {
  const g = table();
  g.totals.set("0",{total:0,wins:0,round:0,role:4,streak:0});
  for (let i=1;i<=5;i++) {
    deal(g,players(4),{},"easy",1,n=>n-1);
    g.seats.forEach((p,index)=>{p.hand=[index*4];});
    g.turn=0;
    play(g,[0]); play(g,[4]); play(g,[8]);
    assert.equal(g.seats[0].counts[11],Number(i===1));
    assert.equal(g.seats[0].counts[14],Number(i===5));
    assert.equal(g.results[0].total,4*i);
  }
});

test("refus des actions périmées, aucun secret sur la vue publique et déplacement privé", () => {
  const { presidentTables } = require("./president");
  const hub = { id:"hub", gameId:"president", gameNumber:1, presidentOptions:{}, botDifficulty:"easy",
    players:players(2).map(p=>({...p,connected:true})) };
  const hands = new Map();
  const api = presidentTables(()=>hub,()=>api.refresh(hub),(p,data)=>hands.set(p.id,data),async()=>{});
  api.begin(hub);
  try {
    const player = hub.players.find(p=>p.id===hub.president.turn);
    const card = hands.get(player.id).cards.at(-1);
    const request = {hubId:hub.id,gameNumber:1,version:hub.president.version,choice:{type:"play",cards:[card],value:rank(card)}};
    api.action({hub,player},request);
    api.action({hub,player},request);
    assert.equal(hub.president.version,request.version+1);
    assert.equal(hands.get(player.id).cards.length,25);
    assert.deepEqual(hub.president.pile[0].cards,[card]);
    assert.ok(!JSON.stringify(hub).includes('"hand"'));
  } finally { api.drop(hub); }
});

test("les deux bénéficiaires valident la même version sans révéler les cartes en transit", async () => {
  const { presidentTables } = require("./president");
  const hub = { id:"hub4", gameId:"president", gameNumber:1, presidentOptions:{ exchanges:true },
    players:players(4).map(p=>({...p,connected:true})) };
  const hands = new Map();
  const api = presidentTables(()=>hub,()=>api.refresh(hub),(p,data)=>hands.set(p.id,data),async()=>{});
  function send(id, choice, version = hub.president.version) {
    const player = hub.players.find(p=>p.id === id);
    api.action({hub, player}, {hubId:hub.id, gameNumber:1, version, choice});
  }
  api.begin(hub);
  try {
    for (let i=0; i<300 && hub.president.phase === "play"; i++) {
      const { turn, pile, reversed, skipped } = hub.president;
      const move = moves(hands.get(turn).cards, pile.at(-1), reversed, skipped)[0];
      send(turn, move ? {type:"play", ...move} : {type:"pass"});
    }
    assert.equal(hub.president.phase,"results");
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(hub.president.saving, false);
    api.begin(hub);
    const { transfers, version } = hub.president;
    const donors = transfers.filter(t=>!t.ready);
    assert.equal(donors.length,2);
    for (const {from, count} of donors) {
      send(from, {type:"give", cards:hands.get(from).cards.slice(-count)}, version);
    }
    assert.equal(hub.president.phase,"transfer");
    assert.equal(hub.president.deadline - hub.president.started,3600);
    for (const {from,count} of transfers) {
      assert.equal(hands.get(from).received,undefined);
      assert.equal(hands.get(from).cards.length,13-count);
      assert.equal(hands.get(from).given.length,count);
    }
  } finally { api.drop(hub); }
});
