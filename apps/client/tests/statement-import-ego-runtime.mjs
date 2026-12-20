import { readFile } from "node:fs/promises";
export async function verifyStatementWorker(page) {

  const generated = await readFile(new URL("../src/features/finance/data/statementPdfWorkerAssets.generated.ts", import.meta.url), "utf8").then(source => source.replaceAll("\r\n", "\n"));
  const match = generated.match(/export const statementPdfWorkerHtml = (.*);\nexport const statementPdfWorkerCspHash/s);
  if (!match) throw new Error("Generated worker HTML was not found");
  const workerHtml = JSON.parse(match[1]);
  const pdf = (await readFile(new URL("../../../docs/test-fixtures/statement-import/statement-text.pdf", import.meta.url))).toString("base64");
  const xlsx = (await readFile(new URL("../../../docs/test-fixtures/statement-import/statement-xlsx.xlsx", import.meta.url))).toString("base64");
  await page.goto("data:text/html,<html><body></body></html>");

  const result = await page.evaluate(({ workerHtml, pdf, xlsx }) => new Promise((resolve, reject) => {
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox", "allow-scripts");
    frame.srcdoc = workerHtml;
    document.body.appendChild(frame);
    let stage = 0;
    const timer = setTimeout(() => { window.removeEventListener("message", receive); reject(new Error("offline worker runtime timed out")); }, 30000);
    function send(format, id, base64, sheetIndex) {
      const binary = atob(base64);
      const bytes = Uint8Array.from(binary, value => value.charCodeAt(0)).buffer;
      frame.contentWindow.postMessage({ type: "parse", id, format, sheetIndex, bytes }, "*", [bytes]);
    }
    function receive(event) {
      if (event.source !== frame.contentWindow) return;
      const message = event.data;
      if (message?.type === "ready" && stage === 0) {
        stage = 1;
        send("pdf", "runtime-pdf", pdf, 0);
      } else if (message?.type === "error") {
        clearTimeout(timer); window.removeEventListener("message", receive);
        reject(new Error("worker returned error: " + message.format));
      } else if (message?.type === "result" && message.format === "pdf" && stage === 1) {
        if (message.pages?.length !== 1 || !message.pages[0].items.some(item => item.text.includes("Synthetic Payroll"))) {
          clearTimeout(timer); window.removeEventListener("message", receive); reject(new Error("PDF worker output did not match the fixture")); return;
        }
        stage = 2;
        send("xlsx", "runtime-xlsx", xlsx, 1);
      } else if (message?.type === "result" && message.format === "xlsx" && stage === 2) {
        clearTimeout(timer); window.removeEventListener("message", receive);
        if (message.sheetNames?.length !== 1 || message.rows?.length !== 5 || !message.rows[1]?.some(cell => cell.value.includes("Synthetic Payroll")) || message.rows[1][0]?.value !== "46297" || message.rows[1][4]?.value !== "85000") {
          reject(new Error("XLSX worker output did not match the fixture")); return;
        }
        resolve({ pdfPages: 1, xlsxSheets: message.sheetNames, xlsxRows: message.rows.length,
          firstXlsxData: message.rows[1].map(cell => cell.value) });
      }
    }
    window.addEventListener("message", receive);
  }), { workerHtml, pdf, xlsx });
  return result;
}

if (typeof taskSpace === "function") {
  const task = await taskSpace("LifeOS statement parser runtime");
  console.log(await verifyStatementWorker(task.page("p1")));
}
