const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { openDatabase } = require("./database");
const { gameDatabase } = require("./gameDatabase");
const { createCard7Store } = require("./card7Store");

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
  assert.equal(a.rn.toFixed(2),'66.24');
  assert.equal(b.rn,50);
  assert.equal(c.rn.toFixed(2),'33.76');
  assert.ok(c.ratingAt > now);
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
  await store.importOffline(a.id, offline);
  await store.importOffline(a.id, offline);
  const local = await store.profile(a.id);
  assert.equal(local.rating,a.rn);
  assert.equal(local.stats.rounds,3);
  assert.equal(local.stats.matches,2);
  assert.equal(local.stats.six,1);
  assert.equal(local.stats.wins,1);
  const ratings = new Map([[ids[0],450],[ids[1],50]]);
  const tie = await store.record({ ...input, number: 3, ratings, rows: input.rows.slice(0,2).map(row => ({ ...row, points: 12 })) });
  const favorite = tie.find(row => row.accountId === ids[0]);
  assert.ok(Math.abs(favorite.after - favorite.before - 32 * (.5 - 10/11)) < 1e-10);
  const gap = await store.record({ ...input, number: 4, ratings: new Map(ids.map(id => [id,50])),
    rows: input.rows.slice(0,2).map((row,i) => ({...row, points: i ? 0 : 78})) });
  assert.ok(gap.every(row => Math.abs(Math.abs(row.after-row.before)-24) < 1e-10));
  assert.deepEqual(await snapshot(),before);
});
