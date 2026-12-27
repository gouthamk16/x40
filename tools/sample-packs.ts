import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { zipSync, type Zippable } from "fflate";
import type { Plugin } from "vite";

const ID = "virtual:sample-packs", RESOLVED = `\0${ID}`;

/** One sample folder as a zip in base64. Some static hosts refuse robot files and zips, but all serve text. */
function pack(folder: string): string {
  const files: Zippable = {};
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[path.slice(folder.length + 1).replaceAll("\\", "/")] = new Uint8Array(readFileSync(path));
  }
  return Buffer.from(zipSync(files, { level: 9, mtime: "2026-01-01" })).toString("base64");
}

/** Provides `virtual:sample-packs`: the address of each sample's pack, by sample id. */
export function samplePacks(root: string): Plugin {
  const ids = readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory()).map(e => e.name);
  let serving = false;
  return {
    name: "sample-packs",
    configResolved(config) { serving = config.command === "serve"; },
    resolveId: id => (id === ID ? RESOLVED : null),
    load(id) {
      if (id !== RESOLVED) return null;
      const address = (sample: string) => (serving ? JSON.stringify(`/sample-packs/${sample}.txt`)
        : `import.meta.ROLLUP_FILE_URL_${this.emitFile({ type: "asset", name: `${sample}.pack.txt`, source: pack(join(root, sample)) })}`);
      return `export default { ${ids.map(sample => `${JSON.stringify(sample)}: ${address(sample)}`).join(", ")} };`;
    },
    configureServer(server) {
      server.middlewares.use("/sample-packs", (request, response, next) => {
        const sample = request.url?.match(/^\/([\w-]+)\.txt/)?.[1];
        if (sample && ids.includes(sample)) response.end(pack(join(root, sample))); else next();
      });
    },
  };
}
