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
 assert.equal(result.previous_week_net_minor,'-49000');
 assert.equal(result.history_start,'2026-10-29');assert.equal(result.history_end,'2026-11-25');
 assert.equal(result.days[0].date,'2026-11-27');assert.equal(result.days[0].expected_net_minor,'-7000');assert.equal(result.days[0].projected_balance_minor,'193000');
 assert.equal(result.days[6].projected_balance_minor,'151000');assert.match(result.message,/not included/);
});
test('withholds forecast when history is incomplete or sparse',()=>{
 const incomplete=calculateSevenDayForecast({transactions:history(),actualBalanceMinor:'200000',timezone:'Asia/Kolkata',asOf,completeHistory:false});
 assert.equal(incomplete.status,'insufficient_history');assert.equal(incomplete.days.length,0);assert.equal(incomplete.previous_week_net_minor,null);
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

test("rolling forecasts use only prior completed days and expose lag when spending grows", () => {
  // Weekly seasonality plus a one-rupee increase in expenses each day.
  // For a given weekday, the four samples are 7, 14, 21 and 28 days
  // before its projection, except day seven (today is still incomplete).
  const date = index => new Date(Date.UTC(2026, 10, 1 + index, 12));
  const expense = index => 10000 + 100 * index + 1200 * date(index).getUTCDay();
  const rows = Array.from({ length: 92 }, (_, index) => ({
    kind: "expense", status: "posted", amount_minor: String(expense(index)),
    occurred_at: date(index).toISOString(),
  }));
  let totalAbsoluteError = 0;
  let predictions = 0;
  for (let origin = 28; origin < 84; origin += 7) {
    const input = {actualBalanceMinor: "500000", timezone: "Asia/Kolkata",
      asOf: date(origin), completeHistory: true};
    const result = calculateSevenDayForecast({...input, transactions: rows.slice(origin - 28, origin)});
    // Even if the caller supplies future rows, they must never improve this score.
    assert.deepEqual(calculateSevenDayForecast({...input, transactions: rows}), result);
    assert.equal(result.days.length, 7);
    let actual = 500000;
    for (const [index, day] of result.days.entries()) {
      const amount = expense(origin + index + 1);
      actual -= amount;
      const error = Number(day.expected_net_minor) + amount;
      assert.equal(error, index === 6 ? 2450 : 1750);
      totalAbsoluteError += Math.abs(error);
      predictions++;
    }
    assert.equal(Number(result.days.at(-1).projected_balance_minor) - actual, 12950);
  }
  assert.equal(predictions, 56);
  assert.equal(totalAbsoluteError / predictions, 1850);
});

test("isolated spikes have limited influence without losing their historical range", () => {
  for (const kind of ["income", "expense"]) {
    const transactions = history();
    transactions.push({ kind, status: "posted", amount_minor: "16000", occurred_at: "2026-11-20T08:00:00Z" });
    const result = calculateSevenDayForecast({ transactions, actualBalanceMinor: "200000",
      timezone: "Asia/Kolkata", asOf, completeHistory: true });
    const direction = kind === "income" ? 1n : -1n;
    const first = result.days[0];
    assert.equal(BigInt(first.expected_net_minor), -7000n + direction * 1000n);
    assert.equal(BigInt(first.lower_net_minor), -7000n + direction * 4000n - 10240n);
    assert.equal(BigInt(first.upper_net_minor), -7000n + direction * 4000n + 10240n);
    assert.equal(BigInt(result.days.at(-1).projected_balance_minor), 151000n + direction * 1000n);
    for (const d of result.days) {
      assert.ok(BigInt(d.lower_balance_minor) <= BigInt(d.projected_balance_minor));
      assert.ok(BigInt(d.projected_balance_minor) <= BigInt(d.upper_balance_minor));
    }
  }
});

test("56-day estimates require independent coverage in both halves and weight recent history", () => {
  const recent = history();
  const older = recent.map(row => ({ ...row,
    occurred_at: new Date(Date.parse(row.occurred_at) - 28 * 86400000).toISOString(),
    amount_minor: row.kind === "expense" ? "18000" : row.amount_minor }));
  const run = (transactions, historyDays = 56, completeHistory = true) => calculateSevenDayForecast({
    transactions, actualBalanceMinor: "200000", timezone: "Asia/Kolkata", asOf, historyDays, completeHistory });
  const extended = run([...older, ...recent]);
  assert.equal(extended.coverage_days, 56);
  assert.equal(extended.history_start, "2026-10-01");
  assert.equal(extended.transactions_used, 112);
  assert.equal(extended.previous_week_net_minor, "-49000");
  assert.equal(extended.days[0].expected_net_minor, "-9000");
  assert.equal(extended.days[6].projected_balance_minor, "137000");
  assert.deepEqual(run([...older.slice(0,12), ...recent]), run(recent, 28));
  assert.equal(run([...older, ...recent.slice(0,12)]).days.length, 0);
  assert.equal(run([...older, ...recent], 56, false).days.length, 0);
  assert.deepEqual(run([...older, ...recent], 28), run(recent, 28));
});
