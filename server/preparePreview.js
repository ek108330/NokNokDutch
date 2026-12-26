// Build an empty cluster once so the free preview does not run initdb at startup.
// Never copy the contents of an existing database into the build.
async function prepare() {
  if (!process.env.RENDER || process.env.DATABASE_URL || process.env.FICODUTCH_LOCAL_DB !== "memory://") return;
  const { PGlite } = require("@electric-sql/pglite");
  const { writeFile } = require("node:fs/promises");
  const db = new PGlite("memory://");
  try {
    await db.waitReady;
    const empty = await db.dumpDataDir("none");
    await writeFile("node_modules/card7-empty.tar", new Uint8Array(await empty.arrayBuffer()));
  } finally {
    await db.close();
  }
}

prepare().catch(error => {
  console.error("Initialisation de la base temporaire impossible", error.name);
  process.exitCode = 1;
});
