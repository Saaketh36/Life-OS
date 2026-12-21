import { mkdir, readdir, cp, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { verifyExport } from "./verify-export.mjs";

export async function prepareVercel(root, project, env = process.env) {
  const report = await verifyExport(root, { env });
  const files = await readdir(root);
  const routes = [
    { src: "/(.*)", headers: { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" }, continue: true },
    { src: "^/$", dest: "/index.html" },
    { src: "^/transaction/[^/]+/?$", dest: "/index.html" },
  ];
  for (const file of files.sort()) {
    if (!/^[a-z][a-z0-9-]*\.html$/.test(file) || file === "index.html") continue;
    const path = "/" + file.slice(0, -5);
    routes.push(
      { src: "^" + path + "/(index[.]html)?$", status: 302, headers: { Location: path } },
      { src: "^" + path + "$", dest: "/" + file },
    );
  }
  const output = join(project, ".vercel", "output");
  const assets = join(output, "static");
  await mkdir(join(project, ".vercel"), { recursive: true });
  await mkdir(output);
  await cp(root, assets, { recursive: true, filter: source => source !== join(root, "_redirects") });
  await verifyExport(assets, { env });
  const config = { version: 3, routes };
  await writeFile(join(output, "config.json"), JSON.stringify(config, null, 2));
  return { ...report, files: report.files - Number(files.includes("_redirects")), routes: routes.length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (process.argv.length !== 4) throw Error("Usage: prepare-vercel.mjs EXPORT NEW_PROJECT_DIRECTORY");
  console.log(await prepareVercel(resolve(process.argv[2]), resolve(process.argv[3])));
}
