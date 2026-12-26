const { calculateRatings } = require("./roundRating");
const { ratingProtectionMs } = require("../shared/accountTiming.json");

async function createCard7Store(db) {
  await db.migrate(`
    CREATE TABLE IF NOT EXISTS standings (
      account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
      rn double precision NOT NULL DEFAULT 50, rated integer NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS rounds (
      match_id text NOT NULL, number integer NOT NULL, account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
      played_at bigint NOT NULL, ranked boolean NOT NULL, rated boolean NOT NULL,
      before_rn double precision NOT NULL, after_rn double precision NOT NULL, result jsonb NOT NULL,
      PRIMARY KEY (match_id, number, account_id)
    );
    CREATE INDEX IF NOT EXISTS rounds_profile ON rounds(account_id, played_at DESC);
  `);

  async function getRating(id) {
    return (await db.query("SELECT rn FROM standings WHERE account_id=$1", [id])).rows[0]?.rn ?? 50;
  }

  async function record({ match, number, started, at, ranked, rows }) {
    if (!rows.length) return [];
    return db.transaction(async tx => {
      const ids = rows.map(row => row.accountId).sort();
      await tx.query(`INSERT INTO standings(account_id)
        SELECT id FROM accounts WHERE id=ANY($1::uuid[]) AND NOT is_demo_bot ORDER BY id ON CONFLICT DO NOTHING`, [ids]);
      const { rows: players } = await tx.query(`SELECT s.account_id, rn, rated, registered_at
        FROM standings s JOIN accounts a ON a.id=s.account_id
        WHERE s.account_id=ANY($1::uuid[]) ORDER BY s.account_id FOR UPDATE OF s`, [ids]);
      const previous = await tx.query(`SELECT account_id AS "accountId", before_rn AS before, after_rn AS after
        FROM rounds WHERE match_id=$1 AND number=$2`, [match, number]);
      if (previous.rows.length) return previous.rows;
      const eligible = players.filter(p => ranked && (p.registered_at == null || Number(p.registered_at) + ratingProtectionMs <= started));
      const encounters = new Map(eligible.map(p => [p.account_id, new Map()]));
      if (eligible.length > 1) {
        const { rows: pairs } = await tx.query(`SELECT a.account_id AS player, b.account_id AS opponent, count(*)::int AS common
          FROM rounds a JOIN rounds b USING(match_id, number)
          WHERE a.account_id=ANY($1::uuid[]) AND b.account_id=ANY($1::uuid[]) AND a.rated AND b.rated
          AND a.played_at > $2 AND a.account_id <> b.account_id GROUP BY a.account_id,b.account_id`, [ids, at - 86400000]);
        for (const pair of pairs) encounters.get(pair.player)?.set(pair.opponent, pair.common);
      }
      // The shared comparison rewards lower values. Negate Card7 points only at this boundary.
      const changes = calculateRatings(eligible.map(p => {
        const row = rows.find(r => r.accountId === p.account_id);
        return { accountId: p.account_id, rating: p.rn, ratedRounds: p.rated, score: -row.points, forfeited: row.status === "left" };
      }), encounters);
      const saved = [];
      for (const { account_id: id, rn } of players) {
        const change = changes.find(entry => entry.accountId === id);
        const after = change?.after ?? rn;
        const row = rows.find(r => r.accountId === id);
        await tx.query("INSERT INTO rounds VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
          [match, number, id, at, ranked, !!change, rn, after, JSON.stringify(row)]);
        if (change) await tx.query("UPDATE standings SET rn=$2,rated=rated+1 WHERE account_id=$1", [id, after]);
        saved.push({ accountId: id, before: rn, after });
      }
      return saved;
    });
  }

  async function profile(id) {
    const { rows } = await db.query(`SELECT match_id AS match, number, played_at AS at, ranked,
      before_rn AS before, after_rn AS after, result FROM rounds WHERE account_id=$1 ORDER BY played_at DESC, number DESC`, [id]);
    const ranked = rows.filter(r => r.ranked);
    const stats = { matches: new Set(ranked.map(r => r.match)).size, rounds: ranked.length, wins: 0, best: 0,
      roundWins: 0, points: 0, bonus: 0, out: 0, secured: 0, stops: 0, streak: 0, comeback: 0,
      chances: 0, sent: 0, received: 0, forced: 0, daring: 0, last: 0, four: 0, survived: 0 };
    let streak = 0;
    for (const { result: r } of ranked) {
      stats.wins += Number(r.won);
      stats.roundWins += Number(r.roundWon);
      stats.comeback += Number(r.comeback);
      stats.best = Math.max(stats.best, r.points);
      stats.points += r.points;
      stats.bonus += Number(r.bonus);
      stats.out += Number(r.status === "out");
      streak = ["out","left"].includes(r.status) ? 0 : streak + 1;
      stats.streak = Math.max(streak, stats.streak);
      if (r.status === "stopped") { stats.secured += r.points; stats.stops++; }
      for (const key of Object.keys(r.stats)) stats[key] += r.stats[key];
    }
    return { stats, rating: await getRating(id), history: rows.slice(0,100) };
  }

  async function ranking() {
    return (await db.query(`SELECT a.id, a.display_name AS name, s.rn, s.rated
      FROM standings s JOIN accounts a ON a.id=s.account_id
      WHERE s.rated>0 ORDER BY s.rn DESC, s.rated DESC, a.id LIMIT 100`)).rows;
  }
  async function getRoundTotals() {
    return (await db.query(`SELECT count(DISTINCT (match_id,number))::int AS "roundsTotal",
      (count(DISTINCT (match_id,number)) FILTER (WHERE played_at >= $1))::int AS "rounds24h" FROM rounds`,
    [Date.now() - 86400000])).rows[0];
  }
  return { record, profile, ranking, getRating, getRoundTotals };
}

module.exports = { createCard7Store };
