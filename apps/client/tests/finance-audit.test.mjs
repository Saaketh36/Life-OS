import assert from 'node:assert/strict';
import test from 'node:test';
import { isPublicSupabaseKey } from '../app.config.ts';
import { createExpenseClassifierStore, emptyExpenseClassifierProfile } from '../src/features/finance/data/expenseClassifierProfileContract.ts';
import { executeFinanceMutation, financeAmount, FinanceActionError } from '../src/features/finance/data/financeMutation.ts';
import { collectFinancePages } from '../src/features/finance/data/financePages.ts';
import { localDateBoundary } from '../src/shared/utils/localDateBoundary.ts';
import { getReportingDate, isCalendarDate } from '../src/shared/utils/reportingPeriod.ts';

test('Expo config accepts only public Supabase keys and never needs a live secret for validation', () => {
  const fakeJwt = role => `e30.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.dummy`;
  assert.equal(isPublicSupabaseKey(fakeJwt('anon')), true);
  assert.equal(isPublicSupabaseKey('sb_publishable_fake-key'), true);
  for (const key of [fakeJwt('service_role'), fakeJwt('authenticated'), 'sb_secret_fake-key', 'x.x.x', '']) {
    assert.equal(isPublicSupabaseKey(key), false);
  }
});

test('Android classifier settings persist across store instances and reject an owner change', async () => {
  const records = new Map();
  const native = { getItem: key => records.get(key) ?? null, setItem: (key, value) => records.set(key, value), removeItem: key => records.delete(key) };
  const web = new Proxy({}, { get() { throw new Error('Android cannot access browser storage'); } });
  let owner = 'owner-a';
  const store = () => createExpenseClassifierStore('android', async () => owner, { web, native });
  const profile = { ...emptyExpenseClassifierProfile(), merchantMappings: [{ merchant: 'Local Cafe', categoryId: 'food' }] };
  await store().save('owner-a', profile);
  assert.deepEqual(await store().load('owner-a'), profile);
  owner = 'owner-b';
  await assert.rejects(store().save('owner-a', profile), /session changed/);
  await assert.rejects(store().reset('owner-a'), /session changed/);
  assert.deepEqual(await store().load('owner-b'), emptyExpenseClassifierProfile());
  owner = 'owner-a';
  assert.deepEqual(await store().load('owner-a'), profile);
  await store().reset('owner-a');
  assert.deepEqual(await store().load('owner-a'), emptyExpenseClassifierProfile());
});

test('definitive finance rejections unlock editing while gateway and unknown completion retain retry semantics', async () => {
  const reply = code => Promise.resolve({ data: null, error: { code, message: 'private backend details' } });
  const rejected = () => 'Rejected';
  const uncertain = 'Retry the same request';
  for (const code of ['40001', '40P01', '22023', 'P0002']) {
    await assert.rejects(executeFinanceMutation(reply(code), rejected, uncertain), error =>
      error instanceof FinanceActionError && error.code === code && error.message === 'Rejected');
  }
  for (const code of ['PGRST000', '08006', '40003', '']) {
    await assert.rejects(executeFinanceMutation(reply(code), rejected, uncertain), error =>
      !(error instanceof FinanceActionError) && error.message === uncertain);
  }
  assert.throws(() => financeAmount('invalid'), FinanceActionError);
  assert.equal(financeAmount('999999999999.99'), '99999999999999');
  assert.equal(financeAmount('1000000000000.00'), '100000000000000');
  assert.throws(() => financeAmount('1000000000000.01'), FinanceActionError);
  await assert.rejects(executeFinanceMutation(Promise.resolve({ data: null, error: null }), rejected, uncertain), /Retry the same request/);
  const receipt = { replayed: true };
  assert.deepEqual(await executeFinanceMutation(Promise.resolve({ data: receipt, error: null }), rejected, uncertain), receipt);
});

test('an interrupted finance write is bounded and its late rejection is handled', async () => {
  let reject;
  const request = new Promise((_, fail) => { reject = fail; });
  await assert.rejects(executeFinanceMutation(request, () => 'Rejected', 'Retry the same request', 5), /Retry the same request/);
  reject(new Error('late connection loss'));
  await new Promise(resolve => setImmediate(resolve));
});

test('complete report and goal paging accepts empty and short final pages', async () => {
  const rows = [{ id: 'one' }, { id: 'two' }, { id: 'three' }];
  assert.deepEqual(await collectFinancePages(async page => ({ rows: rows.slice(page * 2, page * 2 + 2), total: 3, page, pageSize: 2 }), 4, 'Too many rows'), rows);
  assert.deepEqual(await collectFinancePages(async page => ({ rows: [], total: 0, page, pageSize: 2 }), 4, 'Too many rows'), []);
});

test('incomplete, duplicate, changing or oversized results fail closed', async () => {
  const read = (rowsByPage, countByPage) => page => Promise.resolve({ rows: rowsByPage[page], total: countByPage[page], page, pageSize: 1 });
  for (const fixture of [read([[], []], [2, 2]), read([[{ id: 'one' }], [{ id: 'one' }]], [2, 2]), read([[{ id: 'one' }], [{ id: 'two' }]], [2, 3])]) {
    await assert.rejects(collectFinancePages(fixture, 4, 'Too many rows'), /changed while loading/);
  }
  await assert.rejects(collectFinancePages(read([[{ id: 'one' }]], [5]), 4, 'Too many rows'), /Too many rows/);
});

test('reporting dates reject impossible days and cross boundaries in the configured zone', () => {
  assert.equal(isCalendarDate('2024-02-29'), true);
  for (const invalid of ['2025-02-29', '2026-11-31', '2026-13-01', '0000-01-01', '2026-2-01']) {
    assert.equal(isCalendarDate(invalid), false);
    assert.throws(() => localDateBoundary(invalid, 'Asia/Kolkata'), /valid report date/);
  }
  assert.equal(getReportingDate('Asia/Kolkata', new Date('2026-12-31T20:00:00Z')), '2027-01-01');
});

test('local days handle a skipped midnight, repeated midnight, and a skipped civil date', () => {
  assert.equal(localDateBoundary('2024-03-10', 'America/Havana'), '2024-03-10T05:00:00.000Z');
  assert.equal(localDateBoundary('2024-11-03', 'America/Havana'), '2024-11-03T04:00:00.000Z');
  assert.equal(localDateBoundary('2011-12-30', 'Pacific/Apia'), '2011-12-30T10:00:00.000Z');
});
