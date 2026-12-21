import test from 'node:test';
import assert from 'node:assert/strict';
import {calculateSevenDayForecast} from '../src/features/finance/domain/sevenDayForecast.ts';

const asOf=new Date('2026-11-26T12:00:00.000Z');
function history(){
 const rows=[];
 for(let offset=28;offset>=1;offset--){
  const date=new Date(Date.UTC(2026,10,26-offset)).toISOString().slice(0,10);
  rows.push({kind:'expense',status:'posted',amount_minor:'10000',occurred_at:`${date}T08:00:00.000Z`});
  rows.push({kind:'income',status:'posted',amount_minor:'3000',occurred_at:`${date}T09:00:00.000Z`});
 }
 return rows;
}

test('forecasts seven local calendar days from exact paise using a four-week weekday baseline',()=>{
 const transactions=history();transactions.push({kind:'transfer',status:'posted',amount_minor:'900000',occurred_at:'2026-11-25T10:00:00Z'},{kind:'expense',status:'void',amount_minor:'500000',occurred_at:'2026-11-25T11:00:00Z'});
 const result=calculateSevenDayForecast({transactions,actualBalanceMinor:'200000',timezone:'Asia/Kolkata',asOf,completeHistory:true});
 assert.equal(result.status,'available');assert.equal(result.coverage_days,28);assert.equal(result.transactions_used,56);assert.equal(result.days.length,7);
 assert.equal(result.history_start,'2026-10-29');assert.equal(result.history_end,'2026-11-25');
 assert.equal(result.days[0].date,'2026-11-27');assert.equal(result.days[0].expected_net_minor,'-7000');assert.equal(result.days[0].projected_balance_minor,'193000');
 assert.equal(result.days[6].projected_balance_minor,'151000');assert.match(result.message,/not included/);
});
test('withholds forecast when history is incomplete or sparse',()=>{
 const incomplete=calculateSevenDayForecast({transactions:history(),actualBalanceMinor:'200000',timezone:'Asia/Kolkata',asOf,completeHistory:false});
 assert.equal(incomplete.status,'insufficient_history');assert.equal(incomplete.days.length,0);
 const sparse=calculateSevenDayForecast({transactions:history().slice(0,4),actualBalanceMinor:'200000',timezone:'Asia/Kolkata',asOf,completeHistory:true});
 assert.equal(sparse.status,'insufficient_history');assert.match(sparse.message,/12 posted/);
});
test('rejects malformed money and timezone input',()=>{
 assert.throws(()=>calculateSevenDayForecast({transactions:[{kind:'expense',status:'posted',amount_minor:'9e3',occurred_at:'2026-11-25T00:00:00Z'}],actualBalanceMinor:'100',timezone:'Asia/Kolkata',asOf,completeHistory:true}));
 assert.throws(()=>calculateSevenDayForecast({transactions:[],actualBalanceMinor:'100',timezone:'Not/A_Zone',asOf,completeHistory:true}));
});

test("forecast rows exclude private text while ledger reads still require revision and note", async () => {
  const { parseFinanceSection, parseForecastRows } = await import("../src/features/finance/data/financeContract.ts");
  const row = { id: "synthetic", kind: "income", amount_minor: "100", status: "posted", occurred_at: asOf.toISOString() };
  assert.deepEqual(parseForecastRows([{ ...row, amount_minor: 100, note: "private", revision: 1 }]), [row]);
  assert.deepEqual(parseForecastRows([row]), [row]);
  assert.throws(() => parseFinanceSection("transactions", [row]));
  for (const invalid of [null, {}, [{ ...row, amount_minor: 0.5 }], [{ ...row, status: "unknown" }], [{ ...row, occurred_at: "bad" }]]) {
    assert.throws(() => parseForecastRows(invalid));
  }
});

test("weekday forecast reproduces a held-out weekly pattern across leap day and year boundaries", () => {
  // Sunday through Saturday, in minor units. Friday is payday.
  const pattern = [-510, -312, -145, -297, -510, 6300, -1050];
  for (const start of ["2024-02-25", "2026-12-28", "2026-03-05"]) {
    const asOf = new Date(start + "T12:00:00Z");
    const day = offset => new Date(asOf.getTime() + offset * 86400000);
    const transactions = Array.from({length: 28}, (_, index) => {
      const date = day(index - 28);
      const net = pattern[date.getUTCDay()];
      return {kind: net > 0 ? "income" : "expense", status: "posted",
        amount_minor: String(Math.abs(net)), occurred_at: date.toISOString()};
    });
    const forecast = calculateSevenDayForecast({transactions, actualBalanceMinor: "9000",
      timezone: "America/New_York", asOf, completeHistory: true});
    assert.equal(forecast.days.length, 7);
    let balance = 9000;
    for (const [index, row] of forecast.days.entries()) {
      const expected = day(index + 1);
      const flow = pattern[expected.getUTCDay()];
      balance += flow;
      assert.equal(row.date, expected.toISOString().slice(0, 10));
      assert.equal(row.expected_net_minor, String(flow));
      assert.equal(row.projected_balance_minor, String(balance));
    }
  }
});
