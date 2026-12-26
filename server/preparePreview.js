// Build an empty cluster once so the free preview does not run initdb at startup.
// Never copy the contents of an existing database into the build.
async function prepare() {
  if (process.env.CARD7_PREVIEW !== "1" || process.env.DATABASE_URL || process.env.FICODUTCH_LOCAL_DB !== "memory://") return;
  const { PGlite } = require("@electric-sql/pglite");
  const path = require("node:path");
  const { mkdtemp, writeFile } = require("node:fs/promises");
  const directory = await mkdtemp(path.join(__dirname, "node_modules/card7-empty-"));
  const db = new PGlite(directory);
  await db.waitReady;
  await db.close();
  await writeFile("node_modules/card7-template.txt", path.basename(directory));
}

prepare().catch(error => {
  console.error("Initialisation de la base temporaire impossible", error.name);
  process.exitCode = 1;
});
