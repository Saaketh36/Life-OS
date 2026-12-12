import test from 'node:test';
import assert from 'node:assert/strict';
import { transactionCsv } from '../src/features/finance/data/financeReportCsv.ts';

test('CSV escapes fields and spreadsheet formulas without rounding money',()=>{
 const csv=transactionCsv([{date:'2026-11-26',type:'expense',amount_minor:'123456789012345',status:'posted',account:'Bank',destination:'',category:'Groceries',description:'=SUM(1,2) "quoted"\nprivate'}]);
 assert.match(csv,/"1234567890123.45"/);
 assert.match(csv,/"'=SUM\(1,2\) ""quoted""\nprivate"/);
 assert.equal(csv.split('\r\n').length,3);
});
test('rejects malformed monetary fields',()=>assert.throws(()=>transactionCsv([{date:'',type:'',amount_minor:'Infinity',status:'',account:'',destination:'',category:'',description:''}])));
