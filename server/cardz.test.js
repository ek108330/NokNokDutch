const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { randomUUID } = require("node:crypto");
const { openDatabase } = require("./database");
const { gameDatabase } = require("./gameDatabase");
const { canChangeGame } = require("./gameModules");
const { changeHubGame } = require("./hubManager");

test("seul l’hôte peut changer de jeu au lobby ou entre les manches", () => {
  const player = { connected: true, isHost: true };
  const hub = { id: "hub", players: [player], gameId: "dutch", gameNumber: 1, clockVersion: 0 };
  const request = { hubId: hub.id, gameId: "fixture", gameNumber: 1, roundNumber: 2 };
  const allowed = () => canChangeGame({ hub, player }, request, new Set(["fixture"]));
  assert.ok(allowed());
  player.isHost = false;
  assert.ok(!allowed());
  player.isHost = true;
  hub.gameStarted = true;
  assert.ok(!allowed());
  hub.resultsRound = 2;
  assert.ok(allowed());
  hub.startingRound = 3;
  assert.ok(!allowed());
  delete hub.startingRound;
  hub.tournamentId = "edition";
  assert.ok(!allowed());
  delete hub.tournamentId;
  hub.players.push(...Array(6).fill({}));
  assert.ok(!allowed());
  hub.players.splice(1);
  hub.isUnranked = true;
  hub.botDifficulty = "expert";
  changeHubGame(hub, request.gameId, { endThreshold: 40, botDifficulty: "easy" });
  assert.equal(hub.botDifficulty, "expert");
  assert.equal(hub.isUnranked, true);
  assert.equal(hub.players[0], player);
  assert.ok(player.isHost);
  assert.equal(hub.gameNumber, 2);
  assert.equal(hub.endThreshold, 40);
  assert.ok(!allowed());
});

test("Cardz conserve les profils Dutch et isole les tentatives simultanées", async t => {
  const db = await openDatabase({ local: "memory://" });
  t.after(() => db.close());
  const id = randomUUID();
  await db.query("INSERT INTO accounts (id, handle, display_name, password_hash) VALUES ($1,'alice','Alice','test')", [id]);
  await db.query("INSERT INTO player_stats (account_id, rn, rounds) VALUES ($1,78,42)", [id]);
  const schema = readFileSync(join(__dirname, "schema.sql"), "utf8");
  const tournament = readFileSync(join(__dirname, "tournamentSchema.sql"), "utf8");
  const dutch = gameDatabase(db, "dutch");
  const fixture = gameDatabase(db, "fixture");
  await fixture.migrate(schema.slice(schema.indexOf("CREATE TABLE IF NOT EXISTS matches (")));
  await fixture.query("INSERT INTO player_stats (account_id) VALUES ($1)", [id]);
  for (const game of [dutch, fixture]) {
    await game.migrate(tournament);
    await game.query("INSERT INTO weekly_tournaments(id,start_at,config) VALUES ('week',1,'{}')");
    await game.query("INSERT INTO tournament_players(tournament_id,account_id) VALUES ('week',$1)", [id]);
    await game.query(`INSERT INTO tournament_attempts
      (id,tournament_id,account_id,phase,number,bots,status,started_at,changed_at)
      VALUES ($1,'week',$2,0,1,1,'active',1,1)`, [randomUUID(), id]);
    await game.migrate(tournament);
    assert.equal((await game.query("SELECT status FROM tournament_attempts")).rows[0].status, "active");
  }
  await dutch.migrate(schema);
  assert.deepEqual((await dutch.query("SELECT rn, rounds FROM player_stats")).rows, [{ rn: 78, rounds: 42 }]);
  assert.deepEqual((await fixture.query("SELECT rn, rounds FROM player_stats")).rows, [{ rn: 50, rounds: 0 }]);
});
