import test from 'node:test';
import assert from 'node:assert/strict';
import {saveAndroidCsvFile} from '../src/features/finance/data/androidCsvExport.ts';

test('Android CSV export asks for a directory and writes UTF-8 BOM CSV through SAF',async()=>{
 const calls=[];
 const saved=await saveAndroidCsvFile({
  requestDirectoryPermissionsAsync:async()=>{calls.push(['pick']);return {granted:true,directoryUri:'content://selected'};},
  createFileAsync:async(...args)=>{calls.push(['create',...args]);return 'content://selected/report.csv';},
  writeAsStringAsync:async(...args)=>calls.push(['write',...args]),utf8Encoding:'utf8',
 },'"Date"\r\n','lifeos-finance-2026-11-01-2026-12-01');
 assert.equal(saved,true);assert.deepEqual(calls[1],['create','content://selected','lifeos-finance-2026-11-01-2026-12-01','text/csv']);
 assert.deepEqual(calls[2],['write','content://selected/report.csv','\ufeff"Date"\r\n',{encoding:'utf8'}]);
});
test('cancelled directory selection creates no file',async()=>{
 let created=false;
 const saved=await saveAndroidCsvFile({requestDirectoryPermissionsAsync:async()=>({granted:false,directoryUri:''}),createFileAsync:async()=>{created=true;return '';},writeAsStringAsync:async()=>{},utf8Encoding:'utf8'},'csv','report');
 assert.equal(saved,false);assert.equal(created,false);
});
