import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

const root = "dist";
const prefix = "/Elrazi-E-Exam/assets/";

async function rewrite(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await rewrite(path);
      continue;
    }
    if (!/\.(?:js|css|html|json|webmanifest)$/i.test(entry.name)) continue;
    const source = await readFile(path, "utf8");
    const updated = source
      .replaceAll('"/assets/', `"${prefix}`)
      .replaceAll("'/assets/", `'${prefix}`)
      .replaceAll("(/assets/", `(${prefix}`);
    if (updated !== source) await writeFile(path, updated);
  }
}

await rewrite(root);
