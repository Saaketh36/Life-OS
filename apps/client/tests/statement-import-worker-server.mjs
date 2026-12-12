import { createServer } from "node:http";
import { readFileSync } from "node:fs";
const appRoot = new URL("../", import.meta.url);
const source = readFileSync(new URL("../src/features/finance/data/statementPdfWorkerAssets.generated.ts", import.meta.url), "utf8");
const prefix = "export const statementPdfWorkerHtml = ";
const line = source.split("\n").find(value => value.startsWith(prefix));
const parserHtml = JSON.parse(line.slice(prefix.length, -1));
const pdf = readFileSync(new URL("../../../docs/test-fixtures/statement-import/statement-text.pdf", import.meta.url));
const xlsx = readFileSync(new URL("../../../docs/test-fixtures/statement-import/statement-xlsx.xlsx", import.meta.url));
const wrapper = `<!doctype html><html><body><pre id="result">waiting</pre><script>
const output=document.getElementById("result");let stage=0;let timer=setTimeout(()=>finish({error:"timeout",stage}),20000);function finish(value){if(window.__done)return;window.__done=true;clearTimeout(timer);window.__workerTestResult=value;output.textContent=JSON.stringify(value)}async function send(format,id,url,sheetIndex){const response=await fetch(url);if(!response.ok)throw Error("fixture");const bytes=await response.arrayBuffer();frame.contentWindow.postMessage({type:"parse",id,format,sheetIndex,bytes},"*",[bytes])}const frame=document.createElement("iframe");frame.setAttribute("sandbox","allow-scripts");frame.src="/parser";document.body.append(frame);window.addEventListener("message",async event=>{if(event.source!==frame.contentWindow)return;const message=event.data;if(message?.type==="ready"&&stage===0){stage=1;await send("pdf","qa-pdf","/fixture/pdf",0)}else if(message?.type==="error"){finish({error:message.format,stage})}else if(message?.type==="result"&&message.format==="pdf"&&stage===1){if(!message.pages?.some(page=>page.items.some(item=>item.text.includes("Synthetic Payroll")))){finish({error:"pdf fixture mismatch"});return}stage=2;await send("xlsx","qa-xlsx","/fixture/xlsx",1)}else if(message?.type==="result"&&message.format==="xlsx"&&stage===2){if(!message.rows?.[1]?.some(cell=>cell.value.includes("Synthetic Payroll"))){finish({error:"xlsx fixture mismatch"});return}finish({pdfPages:1,xlsxSheets:message.sheetNames,xlsxRows:message.rows.length,firstXlsxData:message.rows[1].map(cell=>cell.value)})}});
</script></body></html>`;
createServer((request, response) => {
  if (request.url === "/parser") { response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); response.end(parserHtml); return; }
  if (request.url === "/fixture/pdf") { response.writeHead(200, { "content-type": "application/pdf", "cache-control": "no-store" }); response.end(pdf); return; }
  if (request.url === "/fixture/xlsx") { response.writeHead(200, { "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "cache-control": "no-store" }); response.end(xlsx); return; }
  response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }); response.end(wrapper);
}).listen(4180, "127.0.0.1");