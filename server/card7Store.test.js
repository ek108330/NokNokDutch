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
  const input = { match: "hub:1", number: 1, started: now, at: now, ranked: true,
    rows: ids.map((accountId,i) => ({ accountId, points: 15-i, won: false, roundWon: !i, comeback: false, bonus: false,
      status: "stopped", stats: { chances: 1 } })) };
  await Promise.all([store.record(input),store.record(input)]);
  const [a,b] = await store.ranking();
  assert.equal(a.id, ids[0]);
  assert.ok(a.rn > 50 && b.rn < 50);
  assert.equal(await store.getRating(ids[2]),50);
  await store.record({ ...input, ranked: false, number: 2 });
  const reloaded = await createCard7Store(schema);
  const profile = await reloaded.profile(a.id);
  assert.equal(profile.rating,a.rn);
  assert.equal(profile.stats.matches,1);
  assert.equal(profile.stats.rounds,1);
  assert.equal(profile.stats.chances,1);
  assert.equal(profile.history.length,2);
  assert.deepEqual(await reloaded.getRoundTotals(), { roundsTotal: 2, rounds24h: 2 });
  assert.deepEqual(await snapshot(),before);
});
