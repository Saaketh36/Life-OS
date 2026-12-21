import { lstat, readdir, readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const routes = [
  "index",
  "login",
  "recover",
  "reset-password",
  "home",
  "finance",
  "finance-history",
  "finance-classification",
  "finance-forecast",
  "finance-reports",
  "transaction/[id]",
  "statement-import",
  "vault",
];
const syntheticOrigin = "https://lifeos-test.supabase.co";
const syntheticKey = "sb_publishable_syntheticTestOnly";
const maxBytes = 25 * 1024 * 1024;

function checkPublicKey(key, project) {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return;
  const parts = key.split(".");
  if (parts.length === 3) {
    try {
      const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
      if (claims.role === "anon" && claims.ref === project) return;
    } catch {
      /* Never print the suspect credential. */
    }
  }
  throw new Error("Expected a public project key.");
}

function inspectText(text, synthetic) {
  if (!synthetic && (text.includes(syntheticOrigin) || text.includes(syntheticKey))) {
    throw new Error("Synthetic configuration found in a release candidate.");
  }
  if (
    /sb_secret_[a-zA-Z0-9_-]{12,}|-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----|postgres(?:ql)?:\/\/[^\s/@]+:[^\s/@]+@/i.test(
      text,
    )
  ) {
    throw new Error("Possible private credential in a web asset.");
  }
  for (const token of text.matchAll(/eyJ[\w-]+\.(eyJ[\w-]+)\.[\w-]+/g)) {
    let claims;
    try {
      claims = JSON.parse(Buffer.from(token[1], "base64url").toString("utf8"));
    } catch {
      continue;
    }
    if (claims.role !== "anon" || claims.sub) throw new Error("Non-public token in a web asset.");
  }
}

// Pages falls back to the root document for unmatched URLs. Only allow
// literal same-route aliases, never arbitrary redirects or external destinations.
export function pagesRedirects(files) {
  return [...files].filter(name => /^[a-z][a-z0-9-]*\.html$/.test(name) && name !== "index.html")
    .sort().flatMap(name => {
      const path = "/" + name.slice(0, -5);
      return [path + "/ " + path + " 302", path + "/index.html " + path + " 302"];
    }).join("\n") + "\n";
}

export async function verifyExport(root, { synthetic = false, env = process.env } = {}) {
  const origin = synthetic ? syntheticOrigin : env.EXPO_PUBLIC_SUPABASE_URL?.trim().replace(/\/$/, "");
  const key = synthetic ? syntheticKey : env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!origin || !key || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(origin)) {
    throw new Error("Supply the public Supabase URL and key used to build this export.");
  }
  checkPublicKey(key, new URL(origin).hostname.split(".")[0]);
  const files = new Set(),
    scripts = new Set();
  let configured = false,
    largest = 0,
    htmlCount = 0;
  async function visit(dir, prefix = "") {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const relative = prefix + entry.name;
      const path = join(dir, entry.name);
      if (entry.isSymbolicLink()) throw new Error("Linked paths are not allowed.");
      if (entry.isDirectory()) {
        if (
          relative !== "assets/node_modules" &&
          /^(?:\.git|node_modules|android|ios|backups|documents)$/i.test(entry.name)
        ) {
          throw new Error("Unexpected directory in web output.");
        }
        await visit(path, relative + "/");
        continue;
      }
      if (!entry.isFile() || (!/\.(html|js|png)$/.test(relative) && relative !== "_expo/.routes.json" && relative !== "_redirects")) {
        throw new Error("Unexpected artifact. Inspect the web-only output before release.");
      }
      if (relative.startsWith("assets/node_modules/") && !relative.endsWith(".png"))
        throw new Error("Unexpected dependency asset.");
      files.add(relative);
      if (files.size > 20000) throw new Error("Free Pages file count exceeded.");
      const size = (await lstat(path)).size;
      if (!size || size > maxBytes) throw new Error("Empty or oversized web asset.");
      largest = Math.max(largest, size);
      if (relative.endsWith(".png")) continue;
      const text = await readFile(path, "utf8");
      inspectText(text, synthetic);
      if (relative.endsWith(".js") && text.includes(origin) && text.includes(key)) configured = true;
      if (relative.endsWith(".html")) {
        htmlCount++;
        for (const [, src] of text.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)) {
          if (!src.startsWith("/_expo/static/js/web/")) throw new Error("Unexpected script source.");
          scripts.add(src.slice(1));
        }
      }
    }
  }
  if (!(await lstat(root)).isDirectory()) throw new Error("Use a real export directory.");
  await visit(root);
  if (files.has("_redirects") &&
      (await readFile(join(root, "_redirects"), "utf8")).replaceAll("\r\n", "\n") !== pagesRedirects(files)) {
    throw new Error("Unexpected Pages redirects");
  }
  for (const route of routes) {
    if (!files.has(route + ".html")) throw new Error("Required web route missing: " + route);
  }
  if (!scripts.size || [...scripts].some((src) => !files.has(src)))
    throw new Error("Missing web JavaScript bundle.");
  if (!configured) throw new Error("Web bundle does not match the expected public configuration.");
  return { mode: synthetic ? "synthetic only" : "candidate", files: files.size, htmlCount, largest };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , dir, option] = process.argv;
  if (!dir || (option && option !== "--synthetic"))
    throw new Error("Usage: node verify-export.mjs DIRECTORY [--synthetic]");
  console.log(await verifyExport(dir, { synthetic: option === "--synthetic" }));
}
