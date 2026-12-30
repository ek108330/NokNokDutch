const { ratingProtectionMs } = require("../shared/accountTiming.json");
const { maxRoundPoints } = require("../shared/card7/deck.ts");
const { counters } = require("../shared/card7/engine.ts");

const { repetitionFactor, MAX_RATING } = require("./roundRating");
const DAY = 86_400_000;

function nextRating(me, field, encounters) {
  const k = 1 + .125 * (field.length - 2);
  let total = 0;
  for (const other of field) {
    if (other === me) continue;
    const gap = me.points - other.points;
    const expected = 1 / (1 + 10 ** ((other.rn - me.rn) / 80));
    const margin = 1 + .25 * Math.min(Math.abs(gap) / 30, 1);
    const count = (encounters.get(me.id)?.get(other.id) ?? 0) + 1;
    total += repetitionFactor(count) * margin * ((1 + Math.sign(gap)) / 2 - expected);
  }
  const rn = me.rn + k * total / (field.length - 1);
  return Math.max(0, me.initial - 3, Math.min(MAX_RATING, me.initial + 3, rn));
}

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
    ALTER TABLE rounds ADD COLUMN IF NOT EXISTS rn_version smallint NOT NULL DEFAULT 1;
    CREATE TABLE IF NOT EXISTS rn_transitions (
      version smallint PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS rn_before_transition (
      version smallint REFERENCES rn_transitions(version),
      account_id uuid REFERENCES accounts(id) ON DELETE CASCADE,
      rn double precision NOT NULL, rated integer NOT NULL,
      PRIMARY KEY (version, account_id)
    );
    CREATE INDEX IF NOT EXISTS rounds_profile ON rounds(account_id, played_at DESC);
  `);

  // A single transaction claims the version, archives the old RN and resets Card7 only.
  await db.transaction(async tx => {
    const claimed = await tx.query("INSERT INTO rn_transitions(version) VALUES (2) ON CONFLICT DO NOTHING RETURNING version");
    if (!claimed.rows.length) return;
    await tx.query("LOCK TABLE standings IN SHARE ROW EXCLUSIVE MODE");
    await tx.query("INSERT INTO rn_before_transition SELECT 2, account_id, rn, rated FROM standings");
    await tx.query("UPDATE standings SET rn=50 WHERE rn<>50");
  });

  async function getRating(id) {
    return (await db.query("SELECT rn FROM standings WHERE account_id=$1", [id])).rows[0]?.rn ?? 50;
  }

  async function record({ match, number, at, started = at, ranked, rows }) {
    if (!rows.length) return [];
    return db.transaction(async tx => {
      const ids = rows.map(row => row.accountId).sort();
      await tx.query(`INSERT INTO standings(account_id)
        SELECT id FROM accounts WHERE id=ANY($1::uuid[]) AND NOT is_demo_bot ORDER BY id ON CONFLICT DO NOTHING`, [ids]);
      const { rows: players } = await tx.query(`SELECT s.account_id, s.rn, a.registered_at,
        (SELECT before_rn FROM rounds r WHERE r.match_id=$2 AND r.account_id=s.account_id
          AND r.rn_version=2 ORDER BY r.number LIMIT 1) AS initial
        FROM standings s JOIN accounts a ON a.id=s.account_id
        WHERE s.account_id=ANY($1::uuid[]) ORDER BY s.account_id FOR UPDATE OF s`, [ids, match]);
      const previous = await tx.query(`SELECT account_id AS "accountId", before_rn AS before, after_rn AS after
        FROM rounds WHERE match_id=$1 AND number=$2`, [match, number]);
      if (previous.rows.length) return previous.rows;
      const field = ranked ? players.filter(p => p.registered_at == null ||
        Number(p.registered_at) + ratingProtectionMs <= started).map(p => ({
        id: p.account_id, rn: p.rn, initial: p.initial ?? p.rn,
        points: rows.find(row => row.accountId === p.account_id).points,
      })) : [];
      const encounters = new Map(field.map(p => [p.id, new Map()]));
      if (field.length >= 2) {
        const { rows: pairs } = await tx.query(`SELECT a.account_id AS player, b.account_id AS opponent, count(*)::int AS common
          FROM rounds a JOIN rounds b USING (match_id, number)
          WHERE a.account_id=ANY($1::uuid[]) AND b.account_id=ANY($1::uuid[]) AND a.account_id < b.account_id
            AND a.rated AND b.rated AND a.played_at > $2 AND a.played_at <= $3
          GROUP BY a.account_id,b.account_id`, [field.map(p => p.id), at - DAY, at]);
        for (const { player, opponent, common } of pairs) {
          encounters.get(player).set(opponent, common);
          encounters.get(opponent).set(player, common);
        }
      }
      const saved = [];
      for (const { account_id: id, rn } of players) {
        const me = field.find(p => p.id === id);
        const rated = !!me && field.length >= 2;
        const after = rated ? nextRating(me, field, encounters) : rn;
        const row = rows.find(r => r.accountId === id);
        await tx.query(`INSERT INTO rounds(match_id, number, account_id, played_at, ranked, rated, before_rn, after_rn, result, rn_version)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,2)`,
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
      ...counters(), combos: 0, doubles: 0, straights: 0, jackpots: 0 };
    let consecutive = 0;
    let measured = 0;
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
      consecutive = r.roundWon ? consecutive + 1 : 0;
      if (consecutive === 5) { stats.combos++; consecutive = 0; }
      stats.doubles += Number(r.stats?.chances >= 2);
      stats.straights += Number(!!r.straight);
      stats.jackpots += Number(!!r.straight && !!r.bonus);
      if (r.stats?.trio !== undefined) measured++;
      // Older rounds only distinguish a forced finish when no voluntary seventh draw occurred.
      if (r.stats?.forcedSeven === undefined && r.bonus && r.stats?.forced > 0 && r.stats.daring === 0) stats.forcedSeven++;
      stats.comeback += Number(!!r.comeback);
      stats.best = Math.max(stats.best, r.points);
      stats.points += r.points;
      stats.bonus += Number(r.bonus);
      stats.out += Number(r.status === "out");
      if (r.status === "stopped") {
        stats.secured += r.points;
        if (r.voluntary === true) stats.stops++;
      }
      for (const key of Object.keys(r.stats ?? {})) stats[key] += r.stats[key];
    }
    const registration = (await db.query("SELECT registered_at FROM accounts WHERE id=$1", [id])).rows[0];
    return { stats, measured, rating: await getRating(id), ratingAt: Number(registration?.registered_at ?? 0) + ratingProtectionMs };
  }

  async function ranking() {
    return (await db.query(`SELECT a.id, a.display_name AS name, a.avatar_style AS "avatarStyle", COALESCE(s.rn,50) AS rn,
      count(*) FILTER (WHERE r.result->>'finished'='true')::int AS matches,
      COALESCE(a.registered_at,0) + $1::bigint AS "ratingAt", count(r.number)::int AS rounds,
      count(*) FILTER (WHERE r.result->>'roundWon'='true')::int AS wins,
      sum(r.after_rn-r.before_rn) FILTER (WHERE r.rated AND r.rn_version=2 AND r.played_at >= $2) AS week
      FROM accounts a LEFT JOIN standings s ON a.id=s.account_id LEFT JOIN rounds r ON a.id=r.account_id
      WHERE NOT a.is_demo_bot GROUP BY a.id, a.display_name, a.avatar_style, a.registered_at, s.rn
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
        !valid(row?.points, maxRoundPoints) || !["active","stopped","out"].includes(row.status) ||
        !row.stats || typeof row.stats !== "object") return false;
    const stats = counters();
    for (const key of Object.keys(stats)) {
      const max = { trio: 1, forcedSeven: 1, eliminations: 5 }[key] ?? 1000;
      if (!valid(row.stats[key] ?? 0, max)) return false;
      stats[key] = row.stats[key] ?? 0;
    }
    if (stats.forcedSeven && (!row.bonus || !stats.forced)) return false;
    if (row.stats.trio === undefined) delete stats.trio;
    if (row.stats.forcedSeven === undefined) delete stats.forcedSeven;
    const result = { accountId, stats, points: row.points, status: row.status, straight: row.straight === true,
      finished: row.finished === true, won: row.finished === true && row.won === true,
      roundWon: row.roundWon === true, bonus: row.bonus === true, six: row.six === true,
      hadChance: row.hadChance === true || stats.chances > 0,
      bonusPoints: row.bonus === true ? (row.bonusPoints === 30 && !row.hadChance && !stats.chances ? 30 : 15) : 0,
      voluntary: row.voluntary !== false };
    await record({ match: "local:" + accountId + ":" + match, number, at: Math.min(Date.now(), endedAt),
      ranked: false, rows: [result] });
    return true;
  }
  return { importOffline, record, profile, ranking, getRating, getRoundTotals };
}

module.exports = { createCard7Store, nextRating };
