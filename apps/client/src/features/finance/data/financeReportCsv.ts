export type ReportRow = { date: string; type: string; amount_minor: string; status: string; account: string; destination: string; category: string; description: string };
function cell(value: string): string {
  // Prevent spreadsheet formulas from executing when an exported user-controlled field is opened.
  const safe = /^[\s]*[=+\-@\t\r\n]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g,'""')}"`;
}
function rupees(value: string): string {
  if (!/^\d{1,19}$/.test(value)) throw new Error("Report contains an invalid amount.");
  const amount=BigInt(value);
  return `${amount/100n}.${String(amount%100n).padStart(2,"0")}`;
}
export function transactionCsv(rows: ReportRow[]): string {
  const header=["Date","Type","Amount INR","Status","Account","Destination","Category","Description"];
  return [header.map(cell).join(","),...rows.map(row=>[
    row.date,row.type,rupees(row.amount_minor),row.status,row.account,row.destination,row.category,row.description
  ].map(cell).join(","))].join("\r\n")+"\r\n";
}
