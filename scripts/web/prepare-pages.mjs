import { readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pagesRedirects, verifyExport } from "./verify-export.mjs";

const [, , directory, flag] = process.argv;
if (!directory || (flag && flag !== "--synthetic")) throw Error("Supply an Expo web directory and optional --synthetic");
const root = resolve(directory);
const options = { synthetic: flag === "--synthetic" };
await verifyExport(root, options);
const files = await readdir(root);
if (!files.includes("_redirects")) {
  await writeFile(join(root, "_redirects"), pagesRedirects(files), { flag: "wx" });
}
console.log(await verifyExport(root, options));
