import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { createClient } from '@supabase/supabase-js';

const account = '10000000-0000-4000-8000-000000000001';
const tag = '10000000-0000-4000-8000-000000000002';
const category = '10000000-0000-4000-8000-000000000003';
const transaction = {
  id: '20000000-0000-4000-8000-000000000001', kind: 'expense', amount_minor: '1234',
  occurred_at: '2026-12-31T23:30:00Z', note: 'QA 50%_off', status: 'posted', revision: 2,
  account_id: account, destination_account_id: null, category_id: category,
};
const requests = [];
globalThis.lifeosHistoryTestClient = createClient('https://example.test', 'synthetic-client-key', {
  auth: { autoRefreshToken: false, persistSession: false },
  global: { fetch: async input => {
    requests.push(new URL(input));
    return new Response(JSON.stringify([transaction]), {
      headers: { 'Content-Range': '40-40/41', 'Content-Type': 'application/json' },
    });
  } },
});

// Load the production repository with only its Expo and client bootstrapping substituted.
const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === '@/infrastructure/supabase/client') {
    return { url: 'data:text/javascript,export const supabase = globalThis.lifeosHistoryTestClient;', shortCircuit: true };
  }
  if (specifier === 'expo-crypto') {
    return { url: 'data:text/javascript,export const randomUUID = () => "synthetic";', shortCircuit: true };
  }
  if (specifier.startsWith('@/')) {
    return nextResolve(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context);
  }
  if (context.parentURL?.endsWith('/financeHistory.ts') && specifier.startsWith('.') && !specifier.endsWith('.ts')) {
    return nextResolve(`${specifier}.ts`, context);
  }
  return nextResolve(specifier, context);
} });
let loadHistory;
try { ({ loadHistory } = await import('../src/features/finance/data/financeHistory.ts')); }
finally { hooks.deregister(); }

test('history sends one paged request with tag, account, category, literal search and reporting dates', async () => {
  const response = await loadHistory({ accountId: account, categoryId: category, tagId: tag, search: '50%_off',
    from: '2027-01-01', before: '2027-01-02', sort: 'amount_high', page: 2 }, { reportingTimezone: 'Asia/Kolkata' });
  assert.equal(requests.length, 1);
  const [{ pathname, searchParams: q }] = requests;
  assert.equal(pathname, '/rest/v1/finance_transactions');
  assert.match(q.get('select'), /finance_transaction_tags!inner\(tag_id\)/);
  assert.equal(q.get('finance_transaction_tags.tag_id'), `eq.${tag}`);
  assert.equal(q.get('or'), `(account_id.eq.${account},destination_account_id.eq.${account})`);
  assert.equal(q.get('category_id'), `eq.${category}`);
  assert.equal(q.get('note'), 'ilike.%50\\%\\_off%');
  assert.deepEqual(q.getAll('occurred_at'), ['gte.2026-12-31T18:30:00.000Z', 'lt.2027-01-01T18:30:00.000Z']);
  assert.equal(q.get('order'), 'amount_minor.desc,id.desc');
  assert.equal(q.get('offset'), '40');
  assert.equal(q.get('limit'), '20');
  assert.deepEqual(response, { rows: [transaction], total: 41, page: 2, pageSize: 20 });
});

test('invalid history tags and impossible dates are rejected before issuing a request', async () => {
  const before = requests.length;
  await assert.rejects(loadHistory({ tagId: 'not-a-uuid' }), /Invalid tag/);
  await assert.rejects(loadHistory({ from: '2026-11-31' }, { reportingTimezone: 'Asia/Kolkata' }), /valid start date/);
  assert.equal(requests.length, before);
});
