const { createCard7Store } = require("./card7Store");

// Same RN policy and idempotent round journal as Card7, in a separate schema.
async function createPresidentStore(db) {
  const rounds = await createCard7Store(db);
  async function record(hub, game) {
    const rows = [];
    for (const p of game.seats) {
      const seat = hub.players.find(s => s.id === p.id);
      if (!seat?.accountId || p.isBot) continue;
      rows.push({ accountId: seat.accountId, me: p.id, results: game.results, counts: p.counts,
        series: p.series, plays: p.plays, streak: game.totals.get(p.id).streak, difficulty: game.difficulty,
        points: game.results.find(r => r.id === p.id).score, started: hub.createdAt, interactions: game.interactions,
        events: game.seats.map(s => ({ name: s.name, counts: s.counts })) });
    }
    await rounds.record({ match: hub.id + ":" + hub.gameNumber, number: game.round, at: Date.now(),
      ranked: !hub.isUnranked, rows });
  }
  async function profile(id, since = 0) {
    const { rows } = await db.query("SELECT result, played_at, match_id, number, after_rn, rated FROM rounds WHERE account_id=$1 AND played_at >= $2 ORDER BY played_at DESC, number DESC", [id, since]);
    const priorCounts = Array(15).fill(0);
    if (since > 0) {
      const prior = await db.query(`SELECT idx, sum(amount::int) AS total FROM rounds
        CROSS JOIN LATERAL jsonb_array_elements_text(result::jsonb->'counts') WITH ORDINALITY AS item(amount, idx)
        WHERE account_id=$1 AND played_at < $2 GROUP BY idx`, [id, since]);
      for (const row of prior.rows) priorCounts[Number(row.idx) - 1] = Number(row.total);
    }
    const sessions = new Map();
    const trend = [];
    const counts = Array(15).fill(0);
    const rivals = new Map();
    const recent = [];
    let bestScore = 0, wins = 0, mostWins = 0, safe = 0, mostSafe = 0;
    let points = 0, series = 0, plays = 0, best = 0, penalties = 0;
    for (const { result: r, played_at, match_id, number, after_rn, rated } of rows) {
      if (rated) trend.push({ date: Number(played_at), value: after_rn });
      if (!sessions.has(match_id)) sessions.set(match_id, r.results.every(p => p.total <= r.results.find(s => s.id === r.me).total));
      const mine = r.results.findIndex(p => p.id === r.me);
      bestScore = Math.max(bestScore, r.points);
      wins = mine === 0 ? wins + 1 : 0;
      safe = mine !== r.results.length - 1 ? safe + 1 : 0;
      mostWins = Math.max(mostWins, wins);
      mostSafe = Math.max(mostSafe, safe);
      penalties += Number(r.results[mine].penalty);
      points += r.points;
      best = Math.max(best, r.streak);
      series += r.series;
      plays += r.plays;
      r.counts.forEach((v, i) => { counts[i] += v; });
      if (recent.length < 50) recent.push({ date: Number(played_at), results: r.results, me: r.me, number,
        match: match_id, started: r.started, events: r.events, interactions: r.interactions });
      r.results.forEach(({ name, id }, index) => {
        if (id === r.me) return;
        const key = name + "/" + r.difficulty;
        const item = rivals.get(key) ?? { name, difficulty: r.difficulty, rounds: 0, ahead: 0 };
        item.rounds++;
        if (mine < index) item.ahead++;
        rivals.set(key, item);
      });
    }
    return { counts, points, bestScore, mostWins, mostSafe, priorCounts, series, plays, best, penalties, streak: rows[0]?.result.streak ?? 0,
      games: sessions.size, victories: [...sessions.values()].filter(Boolean).length,
      rating: await rounds.getRating(id), trend: trend.slice(0,100).reverse(),
      rivals: [...rivals.values()].sort((a,b) => b.rounds - a.rounds), recent };
  }
  return { record, profile, getRating: rounds.getRating };
}
module.exports = { createPresidentStore };
