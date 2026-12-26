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

  async function record({ match, number, ratings, at, ranked, rows }) {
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
      // Compute every comparison from the same immutable round snapshot.
      const field = players.map(p => ({
        id: p.account_id, rn: ratings?.get(p.account_id) ?? p.rn,
        points: rows.find(row => row.accountId === p.account_id).points,
      }));
      const rated = ranked && field.length > 1;
      const saved = [];
      for (const { account_id: id, rn } of players) {
        const me = field.find(p => p.id === id);
        let delta = 0;
        if (rated) for (const opponent of field) {
          if (me === opponent) continue;
          const gap = me.points - opponent.points;
          const expected = 1 / (1 + 10 ** ((opponent.rn - me.rn) / 400));
          const weight = 1 + .5 * Math.min(Math.abs(gap) / 50, 1);
          delta += 32 * weight * ((1 + Math.sign(gap)) / 2 - expected) / (field.length - 1);
        }
        const after = rn + delta;
        const row = rows.find(r => r.accountId === id);
        await tx.query("INSERT INTO rounds VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
          [match, number, id, at, ranked, rated, rn, after, JSON.stringify(row)]);
        if (rated) await tx.query("UPDATE standings SET rn=$2,rated=rated+1 WHERE account_id=$1", [id, after]);
        saved.push({ accountId: id, before: rn, after });
      }
      return saved;
    });
  }

  async function profile(id) {
    const { rows } = await db.query(`SELECT r.match_id AS match, r.result,
      COALESCE((r.result->>'finished')::boolean, EXISTS (
        SELECT 1 FROM rounds other WHERE other.match_id=r.match_id AND other.number=r.number
        AND other.result->>'won'='true')) AS finished
      FROM rounds r WHERE r.account_id=$1 ORDER BY r.played_at, r.match_id, r.number`, [id]);
    const stats = { matches: 0, rounds: rows.length, wins: 0, six: 0, best: 0,
      roundWins: 0, points: 0, bonus: 0, out: 0, secured: 0, stops: 0, streak: 0, comeback: 0,
      chances: 0, sent: 0, received: 0, forced: 0, daring: 0, last: 0, four: 0, survived: 0 };
    let streak = 0;
    for (const { result: r, finished } of rows) {
      if (finished) {
        stats.matches++;
        stats.wins += Number(!!r.won);
        streak = r.won ? streak + 1 : 0;
        stats.streak = Math.max(stats.streak, streak);
      }
      stats.six += Number(!!r.six);
      stats.roundWins += Number(!!r.roundWon);
      stats.comeback += Number(!!r.comeback);
      stats.best = Math.max(stats.best, r.points);
      stats.points += r.points;
      stats.bonus += Number(r.bonus);
      stats.out += Number(r.status === "out");
      if (r.status === "stopped") {
        stats.secured += r.points;
        if (r.voluntary !== false) stats.stops++;
      }
      for (const key of Object.keys(r.stats ?? {})) stats[key] += r.stats[key];
    }
    const registration = (await db.query("SELECT registered_at FROM accounts WHERE id=$1", [id])).rows[0];
    return { stats, rating: await getRating(id), ratingAt: Number(registration?.registered_at ?? 0) + ratingProtectionMs };
  }

  async function ranking() {
    return (await db.query(`SELECT a.id, a.display_name AS name, COALESCE(s.rn,50) AS rn,
      COALESCE(a.registered_at,0) + $1::bigint AS "ratingAt", count(r.number)::int AS rounds,
      count(*) FILTER (WHERE r.result->>'roundWon'='true')::int AS wins,
      sum(r.after_rn-r.before_rn) FILTER (WHERE r.rated AND r.played_at >= $2) AS week
      FROM accounts a LEFT JOIN standings s ON a.id=s.account_id LEFT JOIN rounds r ON a.id=r.account_id
      WHERE NOT a.is_demo_bot GROUP BY a.id, a.display_name, a.registered_at, s.rn
      ORDER BY rn DESC, rounds DESC, a.id`, [ratingProtectionMs, Date.now() - 7 * 86400000])).rows.map(p => ({ ...p, ratingAt: Number(p.ratingAt) }));
  }
  async function getRoundTotals() {
    return (await db.query(`SELECT count(DISTINCT (match_id,number))::int AS "roundsTotal",
      (count(DISTINCT (match_id,number)) FILTER (WHERE played_at >= $1))::int AS "rounds24h" FROM rounds`,
    [Date.now() - 86400000])).rows[0];
  }
  async function importOffline(accountId, { match, number, endedAt, row }) {
    const valid = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
    if (typeof match !== "string" || !/^[a-f0-9-]{36}:\d{1,10}$/i.test(match) ||
        !valid(number, 100000) || !number || !valid(endedAt, Date.now() + 86400000) ||
        !valid(row?.points, 78) || !["active","stopped","out"].includes(row.status) ||
        !row.stats || typeof row.stats !== "object") return false;
    const stats = require("../shared/card7/engine.ts").counters();
    for (const key of Object.keys(stats)) {
      if (!valid(row.stats[key] ?? 0, 1000)) return false;
      stats[key] = row.stats[key] ?? 0;
    }
    const result = { accountId, stats, points: row.points, status: row.status,
      finished: row.finished === true, won: row.finished === true && row.won === true,
      roundWon: row.roundWon === true, bonus: row.bonus === true, six: row.six === true,
      voluntary: row.voluntary !== false };
    await record({ match: "local:" + accountId + ":" + match, number, at: Math.min(Date.now(), endedAt),
      ranked: false, rows: [result] });
    return true;
  }
  return { importOffline, record, profile, ranking, getRating, getRoundTotals };
}

module.exports = { createCard7Store };
