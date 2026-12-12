const fs=await import("node:fs/promises");
const crypto=await import("node:crypto");
const task=await taskSpace(2);
const page=task.page("p1");
const generated=await fs.readFile("C:/Projects/LifeOS/apps/client/src/features/finance/data/statementPdfWorkerAssets.generated.ts","utf8");
const match=generated.match(/export const statementPdfWorkerHtml = (.*);\nexport const statementPdfWorkerCspHash/s);
if(!match)throw new Error("generated asset missing");
let html=JSON.parse(match[1]);
const inline=html.match(/<script type="module">([\s\S]*?)<\/script>/);
if(!inline)throw new Error("bootstrap missing");
const debug="window.addEventListener('error',e=>parent.postMessage({type:'boot-error',message:e.message},'*'));window.addEventListener('unhandledrejection',e=>parent.postMessage({type:'boot-error',message:String(e.reason)},'*'));"+inline[1];
const hash=crypto.createHash("sha256").update(debug).digest("base64");
html=html.replace(inline[1],debug).replace(/sha256-[^']+/, "sha256-"+hash);
const pdf=(await fs.readFile("C:/Projects/LifeOS/docs/test-fixtures/statement-import/statement-text.pdf")).toString("base64");
const xlsx=(await fs.readFile("C:/Projects/LifeOS/docs/test-fixtures/statement-import/statement-xlsx.xlsx")).toString("base64");
await page.goto("http://127.0.0.1:4179/");
const result=await page.evaluate(({html,pdf,xlsx})=>new Promise((resolve,reject)=>{
 const frame=document.createElement("iframe");frame.setAttribute("sandbox","allow-scripts");frame.srcdoc=html;document.body.appendChild(frame);
 let stage=0;const timeout=setTimeout(()=>{window.removeEventListener("message",receive);resolve({timeout:true,stage})},12000);
 function send(format,id,base64,sheetIndex){const binary=atob(base64);const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0)).buffer;frame.contentWindow.postMessage({type:"parse",id,format,sheetIndex,bytes},"*",[bytes])}
 function receive(event){if(event.source!==frame.contentWindow)return;const m=event.data;if(m?.type==="boot-error"){clearTimeout(timeout);window.removeEventListener("message",receive);resolve({bootError:m.message,stage});return}
 if(m?.type==="ready"&&stage===0){stage=1;send("pdf","debug-pdf",pdf,0);return}
 if(m?.type==="error"){clearTimeout(timeout);window.removeEventListener("message",receive);resolve({workerError:m.format,stage});return}
 if(m?.type==="result"&&m.format==="pdf"&&stage===1){stage=2;send("xlsx","debug-xlsx",xlsx,1);return}
 if(m?.type==="result"&&m.format==="xlsx"&&stage===2){clearTimeout(timeout);window.removeEventListener("message",receive);resolve({pdfPages:1,xlsxSheets:m.sheetNames,xlsxRows:m.rows.length,firstData:m.rows[1]?.map(x=>x.value)});}}
 window.addEventListener("message",receive)
}),{html,pdf,xlsx});
console.log(JSON.stringify({url:await page.url(),result}));