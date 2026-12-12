import { readFileSync } from "node:fs";
const s=readFileSync("src/features/finance/data/statementPdfWorkerAssets.generated.ts","utf8");
const prefix="export const statementPdfWorkerHtml = ";
const line=s.split("\n").find(x=>x.startsWith(prefix));
const h=JSON.parse(line.slice(prefix.length,-1));
const open="<script type=\"module\">";const start=h.indexOf(open)+open.length;const term="</script>";let at=start;const hits=[];while((at=h.indexOf(term,at))>=0){hits.push({offset:at-start,context:h.slice(Math.max(start,at-80),at+term.length+60)});at+=term.length}
console.log(JSON.stringify({count:hits.length,hits}));