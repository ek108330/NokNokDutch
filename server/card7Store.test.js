const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { openDatabase } = require("./database");
const { gameDatabase } = require("./gameDatabase");
const { createCard7Store, nextRating } = require("./card7Store");

test("Card7 cumule les combos de cinq manches entre parties et importe les médailles une seule fois", async t => {
  const db = await openDatabase({ local: "memory://" });
  t.after(() => db.close());
  const id = randomUUID();
  await db.query("INSERT INTO accounts (id,handle,display_name,password_hash,registered_at) VALUES ($1,'Medals','Medals','test',0)", [id]);
  const store = await createCard7Store(gameDatabase(db,"card7"));
  const match = randomUUID();
  for (let i=1; i<=18; i++) {
    const input = { match: match + ":" + (i <= 6 ? 1 : 2), number: i, endedAt: Date.now()-10000+i,
      row: { points: 15, roundWon: i !== 8, finished: i === 6, status: "stopped", stats: { trio: 0 } } };
    if (i === 18) Object.assign(input.row, { bonus: true, straight: true, points: 109,
      stats: { trio: 1, chances: 2, forced: 1, forcedSeven: 1, malusPoints: 6, eliminations: 1 } });
    await store.importOffline(id, input);
    if (i === 18) await store.importOffline(id, input);
  }
  const { stats, measured } = await store.profile(id);
  assert.equal(measured,18);
  assert.equal(stats.combos,3);
  assert.equal(stats.malusPoints,6);
  for (const key of ["doubles","trio","forcedSeven","eliminations","jackpots","straights"]) assert.equal(stats[key],1,key);
});

test("Card7 isole les RN, protège les nouveaux comptes et conserve chaque manche une seule fois", async t => {
  const db = await openDatabase({ local: "memory://" });
  t.after(() => db.close());
  const ids = [randomUUID(),randomUUID(),randomUUID()];
  const now = Date.now();
  for (const [i,id] of ids.entries()) {
    await db.query("INSERT INTO accounts (id,handle,display_name,password_hash,registered_at) VALUES ($1,$2,$2,'test',$3)",
      [id, "Player" + i, i === 2 ? now : 0]);
    await db.query("INSERT INTO player_stats(account_id,rn,rounds) VALUES ($1,78,42)", [id]);
  }
  const snapshot = async () => (await db.query("SELECT * FROM player_stats ORDER BY account_id")).rows;
  const before = await snapshot();
  const schema = gameDatabase(db,"card7");
  const store = await createCard7Store(schema);
  assert.equal((await store.ranking()).length, 3);
  const input = { match: "hub:1", number: 1, started: now, at: now, ranked: true,
    rows: ids.map((accountId,i) => ({ accountId, points: 15-i, won: false, roundWon: !i, comeback: false, bonus: false,
      status: "stopped", stats: { chances: 1 } })) };
  await Promise.all([store.record(input),store.record(input)]);
  const [a,b,c] = await store.ranking();
  assert.equal(a.id, ids[0]);
  assert.equal(a.rn.toFixed(2),'50.50');
  assert.equal(b.rn,50);
  assert.equal(c.rn.toFixed(2),'49.50');
  assert.equal(b.id,ids[2]);
  assert.ok(b.ratingAt > now);
  await store.record({ ...input, ranked: false, number: 2, rows: input.rows.map(row => ({ ...row, finished: true })) });
  const reloaded = await createCard7Store(schema);
  const profile = await reloaded.profile(a.id);
  assert.equal(profile.rating,a.rn);
  assert.equal(profile.stats.matches,1);
  assert.equal(profile.stats.rounds,2);
  assert.equal(profile.stats.chances,2);
  assert.equal(profile.history,undefined);
  assert.deepEqual(await reloaded.getRoundTotals(), { roundsTotal: 2, rounds24h: 2 });
  const offline = { match: randomUUID()+":1", number: 1, endedAt: now+1, ranked: true,
    row: { ...input.rows[0], finished: true, won: true, six: true } };
  assert.equal(await store.importOffline(a.id, { ...offline, row: { ...offline.row, points: 125 } }), false);
  await store.importOffline(a.id, offline);
  await store.importOffline(a.id, offline);
  const local = await store.profile(a.id);
  assert.equal(local.rating,a.rn);
  assert.equal(local.stats.rounds,3);
  assert.equal(local.stats.matches,2);
  assert.equal(local.stats.six,1);
  assert.equal(local.stats.wins,1);
  assert.equal(await store.importOffline(a.id, { ...offline, match: randomUUID()+":2",
    row: { ...offline.row, six: false, bonus: true, bonusPoints: 30, hadChance: false, stats:{chances:0}, points: 124 } }), true);
  assert.equal((await store.profile(a.id)).stats.best,124);
  const { rows } = await schema.query("SELECT result FROM rounds WHERE account_id=$1 AND NOT ranked", [a.id]);
  assert.ok(rows.some(({result}) => result.bonusPoints === 30 && result.hadChance === false));
  assert.ok(rows.some(({result}) => result.stats.chances === 1 && result.hadChance === true));
  const tie = await store.record({ ...input, number: 3, rows: input.rows.slice(0,2).map(row => ({ ...row, points: 12 })) });
  const favorite = tie.find(row => row.accountId === ids[0]);
  assert.ok(favorite.after < favorite.before && favorite.after > 50);
  assert.deepEqual(await snapshot(),before);
});

test("Card7 conserve le RN antérieur, les manches et le RN Dutch lors de l’unique remise à 50", async t => {
  const db = await openDatabase({ local: "memory://" });
  t.after(() => db.close());
  const ids = [randomUUID(),randomUUID()];
  for (const [i,id] of ids.entries()) {
    await db.query("INSERT INTO accounts(id,handle,display_name,password_hash,registered_at) VALUES ($1,$2,$2,'test',0)",[id,"Test"+i]);
    await db.query("INSERT INTO player_stats(account_id,rn) VALUES ($1,71)",[id]);
  }
  const schema = gameDatabase(db,"card7");
  await schema.migrate(`
    CREATE TABLE standings(account_id uuid PRIMARY KEY, rn double precision DEFAULT 50, rated integer DEFAULT 0);
    CREATE TABLE rounds(match_id text, number integer, account_id uuid, played_at bigint, ranked boolean, rated boolean,
      before_rn double precision, after_rn double precision, result jsonb, PRIMARY KEY(match_id,number,account_id));
  `);
  const now = Date.now();
  await schema.query("INSERT INTO standings VALUES ($1,110,17),($2,-10,17)",ids);
  await schema.query("INSERT INTO rounds VALUES ('ancien',1,$1,$2,true,true,90,110,$3)",[ids[0],now-5000,JSON.stringify({points:45,bonus:true})]);
  const store = await createCard7Store(schema);
  const old = await schema.query("SELECT rn,rated FROM rn_before_transition ORDER BY rn");
  assert.deepEqual(old.rows,[{rn:-10,rated:17},{rn:110,rated:17}]);
  assert.deepEqual((await store.ranking()).map(p=>[p.rn,p.week]),[[50,null],[50,null]]);
  assert.equal((await store.profile(ids[0])).stats.best,45);
  const rows = ids.map((accountId,i)=>({accountId,points:i?0:30,bonus:false}));
  const play = async (match,number,at,reverse=false) => {
    const result = await store.record({match,number,at,ranked:true,rows:reverse ? rows.map(r=>({...r,points:30-r.points})):rows});
    const {before,after} = result.find(r=>r.accountId===ids[0]);
    return [before,after];
  };
  assert.deepEqual(await play("partie",1,now),[50,50.625]);
  assert.equal(await (await createCard7Store(schema)).getRating(ids[0]),50.625);
  for (let i=2;i<=5;i++) await play("partie",i,now+i);
  assert.deepEqual(await play("partie",6,now+6),[53,53]);
  const [,down] = await play("partie",7,now+7,true);
  assert.equal(down.toFixed(2),"52.66");
  const [before,after] = await play("autre",1,now+8);
  assert.ok(after>before && after-before<.32);
  for (let i=9;i<=15;i++) await play("suite"+i,1,now+i);
  const [blocked,next] = await play("suite16",1,now+16);
  assert.equal(blocked,next);
  const [,later] = await play("demain",1,now+86400020);
  assert.ok(later>next);
  assert.deepEqual((await db.query("SELECT rn FROM player_stats WHERE account_id=ANY($1::uuid[])",[ids])).rows,[{rn:71},{rn:71}]);
});

test("Card7 module l’écart, la taille et la force du groupe, sans dépasser les bornes", () => {
  function simulate(rn,other,gap,n,common=0) {
    const me = {id:0,rn,initial:rn,points:gap};
    const field = [me,...Array.from({length:n-1},(_,i)=>({id:i+1,rn:other,points:0}))];
    return nextRating(me,field,new Map([[0,new Map([[1,common]])]]));
  }
  assert.equal(simulate(50,50,30,4),50.78125);
  assert.equal(simulate(50,50,78,6),50.9375);
  assert.equal(simulate(50,50,30,4,15).toFixed(2),"50.52");
  assert.equal(simulate(50,50,30,2,10),50.125);
  assert.equal(simulate(30,70,30,2).toFixed(2),"30.95");
  assert.equal(simulate(70,30,30,2).toFixed(2),"70.30");
  assert.equal(simulate(99.8,99.8,30,2),100);
  assert.equal(simulate(.2,.2,-30,2),0);
});
