const fs = require("node:fs");
const path = require("node:path");
const { MemoryFS } = require("@electric-sql/pglite");

// Populate the in-memory filesystem file by file. Loading a tarball makes
// several simultaneous copies of the entire cluster on the preview instance.
module.exports = function previewMemory() {
  const modules = path.join(__dirname, "node_modules");
  const template = fs.readFileSync(path.join(modules, "card7-template.txt"), "utf8");
  class PreviewFS extends MemoryFS {
    async initialSyncFs() {
      const memory = this.pg.Module.FS;
      function copy(directory, target) {
        memory.mkdirTree(target, 0o700);
        for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
          const source = path.join(directory, item.name);
          const dest = target + "/" + item.name;
          if (item.isDirectory()) copy(source, dest);
          else if (item.isFile()) memory.writeFile(dest, fs.readFileSync(source), { canOwn: true });
        }
      }
      console.info("Card7 · chargement du modèle vide", process.resourceUsage().maxRSS);
      copy(path.join(modules, template), "/pglite/data");
    }
  }
  return new PreviewFS();
};
