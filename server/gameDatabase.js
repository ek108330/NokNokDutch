// Dutch already owns the public game tables. Keep their primary keys, foreign
// keys and historical migrations intact, including during rolling updates.
function gameDatabase(db, gameId) {
  if (gameId === "dutch") return db;
  if (!/^[a-z][a-z0-9_]{0,40}$/.test(gameId)) throw new Error("Identifiant de jeu invalide");
  const schema = "cardz_" + gameId;
  const transaction = work => db.transaction(async tx => {
    await tx.query("SELECT set_config('search_path', $1, true)", [schema]);
    return work(tx);
  });
  return {
    transaction,
    query: (...args) => transaction(tx => tx.query(...args)),
    async migrate(sql) {
      // Only account identities are shared. Never resolve a missing game
      // table against the legacy Dutch tables.
      const migration = sql.replaceAll("REFERENCES accounts(", "REFERENCES public.accounts(");
      await db.migrate(`BEGIN;
        CREATE SCHEMA IF NOT EXISTS ${schema};
        SET LOCAL search_path TO ${schema};
        CREATE OR REPLACE VIEW accounts AS SELECT * FROM public.accounts;
        ${migration}
        COMMIT;`);
    },
  };
}

module.exports = { gameDatabase };
