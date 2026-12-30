const { start, play, nextRound } = require("../shared/card7/engine.ts");
const { botChoice } = require("../shared/card7/bot.ts");
const assert = require("node:assert/strict");
let seed = 127;
function random() {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed / 4294967296;
}

const levels = ["beginner", "easy", "standard-v2", "standard", "expert"];
const stats = levels.map(() => ({ played: 0, wins: 0, rounds: 0, points: 0 }));
const totals = {};
for (let i = 0; i < 100000; i++) {
  const size = 2 + i % 5;
  const goal = [100, 200, 300][Math.floor(i / 5) % 3];
  const group = totals[size + "/" + goal] ??= { games: 0, decisions: 0, rounds: 0, ties: 0, first: 0,
    seats: 0, out: 0, bonus: 0, chances: 0, last: 0, four: 0, survived: 0, sent: 0 };
  const ids = Array.from({ length: size }, (_, j) => String(j));
  const bots = ids.map((_, j) => (Math.floor(i / 15) + j) % levels.length);
  const game = start(ids, 0, random, { goal, seconds: 30 });
  const first = game.players[game.first].id;
  let actions = 0;
  while (game.phase !== "finished") {
    assert.ok(++actions < 10000);
    if (!game.decision) {
      assert.ok(nextRound(game, 0, random));
      continue;
    }
    const { seat } = game.decision;
    const playerId = game.players[seat].id;
    const choice = botChoice(game, levels[bots[playerId]], random);
    assert.ok(play(game, { version: game.version, playerId,
      ...(typeof choice === "string" ? { action: choice } : { action: "give" in choice ? "swap" : "target", ...choice }) }, 0, random));
    group.decisions++;
  }
  group.games++;
  group.ties += Number(game.winners.length > 1);
  group.first += Number(game.winners.includes(first)) / game.winners.length;
  group.rounds += game.history.length;
  for (const id of ids) {
    const stat = stats[bots[id]];
    stat.played++;
    stat.wins += Number(game.winners.includes(id)) / game.winners.length;
    stat.rounds += game.history.length;
    stat.points += game.players.find(p => p.id === id).total;
  }
  for (const rows of game.history) for (const row of rows) {
    group.seats++;
    group.out += Number(row.status === "out");
    group.bonus += Number(row.bonus);
    for (const key of ["chances", "last", "four", "survived", "sent"]) group[key] += row.stats[key];
  }
}
console.log(JSON.stringify({ totals, stats }));
