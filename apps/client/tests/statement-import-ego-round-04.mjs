const fs = await import("node:fs/promises");
const task = await taskSpace(2);
const page = task.page("p1");
const pdf = (await fs.readFile("C:/Projects/LifeOS/docs/test-fixtures/statement-import/statement-text.pdf")).toString("base64");
const result = await page.evaluate(pdf => new Promise(resolve => {
  const frame = document.querySelector("iframe");
  const timer = setTimeout(() => { window.removeEventListener("message", receive); resolve({ timeout: true }); }, 20000);
  function send() { const binary=atob(pdf); const bytes=Uint8Array.from(binary,c=>c.charCodeAt(0)).buffer; frame.contentWindow.postMessage({type:"parse",id:"retry-pdf",format:"pdf",sheetIndex:0,bytes},"*",[bytes]); }
  function receive(event) {
    if (event.source !== frame.contentWindow) return;
    if (event.data?.type === "ready") send();
    else if (event.data?.id === "retry-pdf") { clearTimeout(timer); window.removeEventListener("message",receive); resolve(event.data); }
  }
  window.addEventListener("message",receive);
  send();
}), pdf);
console.log(JSON.stringify({url:await page.url(),result}));