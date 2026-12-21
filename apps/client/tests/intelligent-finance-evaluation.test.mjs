import assert from 'node:assert/strict';
import test from 'node:test';
import { suggestExpenseCategory } from '../src/features/finance/domain/expenseClassification.ts';
import { calculateSevenDayForecast } from '../src/features/finance/domain/sevenDayForecast.ts';

const categories = ['food', 'commute', 'utilities'].map(id => ({ id, name: id, kind: 'expense' }));
const training = {
  food: ['grocery market vegetables', 'restaurant lunch meal', 'bakery bread grocery', 'grocery vegetables dinner'],
  commute: ['train rail ticket', 'metro station ride', 'bus commute ticket', 'metro train commute'],
  utilities: ['electricity utility bill', 'broadband internet invoice', 'water utility bill', 'electricity water invoice'],
};
const labeledExamples = Object.entries(training).flatMap(([categoryId, labels]) => labels.map(description => ({ categoryId, description })));

test('evaluates local Naive Bayes on held-out synthetic expenses and explicit abstentions', t => {
  const fixtures = [
    ['grocery lunch vegetables', 'food'], ['bread meal bakery', 'food'], ['market vegetables dinner', 'food'],
    ['metro rail station', 'commute'], ['bus ride commute', 'commute'], ['train commute ticket', 'commute'],
    ['electricity water bill', 'utilities'], ['broadband utility invoice', 'utilities'], ['internet electricity invoice', 'utilities'],
    ['guitar lesson', 'abstain'], ['grocery metro utilities', 'abstain'], ['unlabelled event', 'abstain'],
  ];
  const labels = [...categories.map(category => category.id), 'abstain'];
  const confusion = Object.fromEntries(labels.map(label => [label, Object.fromEntries(labels.map(prediction => [prediction, 0]))]));
  let correct = 0;
  const confidences = [];
  for (const [description, expected] of fixtures) {
    const result = suggestExpenseCategory({ description, categories, labeledExamples });
    const predicted = result.categoryId ?? 'abstain';
    assert.equal(result.requiresConfirmation, true);
    if (result.categoryId) confidences.push(result.confidence);
    confusion[expected][predicted]++;
    if (expected === predicted) correct++;
  }
  const byClass = Object.fromEntries(categories.map(({ id }) => {
    const tp = confusion[id][id];
    const predicted = labels.reduce((sum, actual) => sum + confusion[actual][id], 0);
    const actual = labels.reduce((sum, predictedLabel) => sum + confusion[id][predictedLabel], 0);
    return [id, { precision: predicted ? tp / predicted : 0, recall: tp / actual, f1: (2 * tp) / (actual + predicted) }];
  }));
  assert.equal(confidences.length, 9);
  assert.ok(confidences.every(value => value >= 0.65 && value <= 1));
  t.diagnostic(JSON.stringify({
    accuracy: correct / fixtures.length,
    abstentions: fixtures.length - confidences.length,
    confidenceRange: [Math.min(...confidences), Math.max(...confidences)],
    byClass, confusion,
  }));
  assert.equal(correct, fixtures.length);
});

test('ignores substring-only merchant names and abstains without known words despite training imbalance', () => {
  const merchant = suggestExpenseCategory({ description: 'takeaway cafe', categories, merchantMappings: [{ merchant: 'cab', categoryId: 'commute' }, { merchant: 'way', categoryId: 'commute' }] });
  assert.equal(merchant.categoryId, null);
  const imbalanced = [...labeledExamples, ...training.food.slice(0, 1).map(description => ({ description, categoryId: 'food' }))];
  for (let i = 0; i < 20; i++) imbalanced.push({ description: 'grocery vegetables', categoryId: 'food' });
  const unknown = suggestExpenseCategory({ description: 'violin tuition', categories, labeledExamples: imbalanced });
  assert.equal(unknown.categoryId, null);
  assert.equal(unknown.source, 'no_match');
  const disabled = categories.map(category => category.id === 'commute' ? { ...category, archived: true } : category);
  assert.equal(suggestExpenseCategory({ description: 'metro train commute', categories: disabled, labeledExamples }).categoryId, null);
});

const dayMs = 86_400_000;
const asOf = new Date('2026-12-31T20:00:00Z');
const prior = new Date('2026-12-04T06:30:00Z');
const regular = Array.from({ length: 28 }, (_, index) => {
  const date = new Date(prior.getTime() + index * dayMs);
  return { occurred_at: date.toISOString(), amount_minor: String(1000 + date.getUTCDay() * 100), status: 'posted', kind: 'expense' };
});
const runForecast = transactions => calculateSevenDayForecast({ transactions, actualBalanceMinor: '9007199254740993', timezone: 'Asia/Kolkata', asOf, completeHistory: true });

test('reports MAE and RMSE against held-out stable and shifted synthetic weeks across a new year', t => {
  const result = runForecast(regular);
  assert.equal(result.status, 'available');
  assert.equal(result.days[0].date, '2027-01-02');
  function metrics(extraDailyExpense) {
    const errors = result.days.map(day => Number(day.expected_net_minor) + 1000 + new Date(`${day.date}T12:00:00Z`).getUTCDay() * 100 + extraDailyExpense);
    return { maePaise: errors.reduce((sum, error) => sum + Math.abs(error), 0) / errors.length,
      rmsePaise: Math.sqrt(errors.reduce((sum, error) => sum + error ** 2, 0) / errors.length) };
  }
  const stable = metrics(0);
  const shifted = metrics(700);
  assert.deepEqual(stable, { maePaise: 0, rmsePaise: 0 });
  assert.deepEqual(shifted, { maePaise: 700, rmsePaise: 700 });
  assert.equal(result.days.at(-1).projected_balance_minor, '9007199254731893');
  t.diagnostic(JSON.stringify({ stable, shifted }));
});

test('zero-spend days influence forecasts, outliers widen ranges, and voids/transfers change neither', () => {
  const sparseDays = regular.filter((_, index) => index % 7 !== 0);
  const baseline = runForecast(sparseDays);
  const outlier = { ...sparseDays[0], amount_minor: '100000000000000' };
  const changed = runForecast([...sparseDays, outlier]);
  const ignored = runForecast([...sparseDays, { ...outlier, kind: 'transfer' }, { ...outlier, status: 'void' }]);
  assert.equal(baseline.days.find(day => day.date === '2027-01-08').expected_net_minor, '0');
  assert.deepEqual(ignored, baseline);
  assert.ok(changed.days.some(day => BigInt(day.upper_net_minor) - BigInt(day.lower_net_minor) > 0n));
  assert.equal(runForecast([]).status, 'insufficient_history');
  assert.throws(() => runForecast([{ ...outlier, occurred_at: 'not a timestamp' }]), /invalid/);
});

test('compares the weekday model to flat and last-week baselines on held-out synthetic days', t => {
  // Only small, bounded differences in synthetic paise are converted for RMSE.
  // Dates use the closed history window, omitting the unfinished current day.
  function score(differences) {
    assert.equal(differences.length, 7);
    assert.ok(differences.every(delta => delta >= -10000n && delta <= 10000n));
    const absolute = differences.reduce((sum, d) => sum + (d < 0n ? -d : d), 0n);
    const squared = differences.reduce((sum, d) => sum + d*d, 0n);
    return { mae: Number(absolute)/7, rmse: Math.sqrt(Number(squared)/7) };
  }
  function compare(weeklyStep, finalOutlier) {
    const rows = regular.map((row, i) => ({
      ...row,
      amount_minor: String(BigInt(row.amount_minor) + BigInt(Math.floor(i / 7))*weeklyStep
        + (i === 27 ? finalOutlier : 0n)),
    }));
    const forecast = runForecast(rows);
    assert.equal(forecast.status, 'available');
    const flat = rows.reduce((sum, row) => sum - BigInt(row.amount_minor), 0n) / 28n;
    const lastWeek = new Map(rows.slice(-7).map(row => [
      new Date(row.occurred_at).getUTCDay(), -BigInt(row.amount_minor),
    ]));
    const errors = { model: [], flat: [], previousWeek: [] };
    for (const day of forecast.days) {
      const weekday = new Date(day.date + 'T12:00:00Z').getUTCDay();
      const truth = -(1000n + BigInt(weekday)*100n + 4n*weeklyStep);
      errors.model.push(BigInt(day.expected_net_minor) - truth);
      errors.flat.push(flat - truth);
      errors.previousWeek.push(lastWeek.get(weekday) - truth);
    }
    return Object.fromEntries(Object.entries(errors).map(([name, values]) => [name, score(values)]));
  }
  const stable = compare(0n, 0n);
  const trend = compare(200n, 0n);
  const spike = compare(0n, 2800n);
  assert.equal(stable.model.mae, 0);
  assert.equal(stable.previousWeek.mae, 0);
  assert.equal(stable.flat.rmse, 200);
  assert.deepEqual(trend.model, {mae:500,rmse:500});
  assert.deepEqual(trend.previousWeek, {mae:200,rmse:200});
  // One 2,800-paise spike now contributes 175 paise instead of 700.
  assert.equal(spike.model.mae,25);
  assert.equal(spike.previousWeek.mae,400);
  t.diagnostic(JSON.stringify({units:'paise/day',stable,trend,spike}));
});
