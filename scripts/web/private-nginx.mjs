import { readdir } from "node:fs/promises";
import { pagesRedirects, verifyExport } from "./verify-export.mjs";
import { resolve } from "node:path";

if (!process.argv[2]) throw Error("Supply the prepared release directory");
const root = resolve(process.argv[2]);
await verifyExport(root);
const files = await readdir(root);
if (!files.includes("_redirects")) throw Error("Prepare the bookmark rules first");
const redirects = pagesRedirects(files).trim().split("\n").map(line => {
  const [from, to] = line.split(" ");
  return "    location = " + from + " { return 302 " + to + "$is_args$args; }";
});
console.log([
  "server {",
  "    listen 127.0.0.1:8080;",
  "    server_name localhost;",
  "    root /srv/lifeos/web;",
  "    absolute_redirect off;",
  "    access_log off;",
  "    add_header X-Content-Type-Options nosniff always;",
  "    add_header Referrer-Policy no-referrer always;",
  "    location = /_redirects { return 404; }",
  "    location = / { try_files /index.html =404; }",
  ...redirects,
  "    location / { try_files $uri.html $uri /index.html; }",
  "}",
].join("\n"));
