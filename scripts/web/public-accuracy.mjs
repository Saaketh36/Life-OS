// Optional offline benchmark. Accept only the pinned public file, never owner exports.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const client = fileURLToPath(new URL("../../apps/client/", import.meta.url));
const tools = dir => createRequire(resolve(dir, "package.json"));
const { chromium } = tools(process.env.LIFEOS_BROWSER_TOOLS)("playwright-core");
const { build } = tools(process.env.LIFEOS_A11Y_TOOLS)("esbuild");
const papa = tools(client)("papaparse");
const period = Number(process.argv[3] ?? 10);
assert.ok([10,11,12,201609,201610,201704,201705,201706].includes(period), "Unknown benchmark period");
const year = period > 12 ? Math.floor(period / 100) : 2014;
const month = period % 100;
const baseline = process.argv[4] === "--baseline";
const prior = process.argv[4] === "--previous";
assert.ok(!process.argv[4] || baseline || prior);
const cutoff = Date.UTC(year, month - 1, 1);
const agencies = new Map();

function readPublicFile(path, digest, expectedMonth) {
  const bytes = readFileSync(path);
  assert.equal(createHash("sha256").update(bytes).digest("hex"), digest);
  const csv = papa.parse(new TextDecoder("windows-1252").decode(bytes), { skipEmptyLines: true });
  assert.equal(csv.errors.length, 0);
  for (const row of csv.data.slice(1)) {
    // Drop padding, zero amounts and credits. Never pass cardholder fields to the page.
    const amount = row[year === 2014 ? 6 : 5]?.trim().replaceAll(",", "");
    if (!amount || amount.startsWith("(") || amount.startsWith("-")) continue;
    assert.match(amount, /^\$?\d+\.\d{2}$/);
    const cents = Number(amount.replace("$", "").replace(".", ""));
    if (!cents) continue;
    const [postingMonth, day, postingYear] = row[9].split(" ")[0].split("/").map(Number);
    assert.equal(postingYear, year);
    if (expectedMonth) assert.equal(postingMonth, expectedMonth);
    const index = (Date.UTC(year, postingMonth - 1, day) - cutoff) / 86400000;
    if (index < -61 || index >= 28) continue;
    const id = row[year === 2014 ? 1 : 6].trim();
    assert.ok(id);
    if (!agencies.has(id)) agencies.set(id, []);
    agencies.get(id).push({ day: index, cents, vendor: row[7].trim(), label: row[10].trim() });
  }
}
if (year === 2014) {
  readPublicFile(process.argv[2], "feaf85fc7ce5b655b425a7706ddd97fcaf428cc0614bc9346964d2dba36a1c32");
} else if (year === 2017) {
  const hashes = {
    january: "2f4aa5571499c085873382364637382a5d1a1308a57aa2d0667eb26193430217",
    febuary: "7ee5f43f1a9bd14f19c947c384289e4d831bf2b7c640a202f3eb8fd92b408beb",
    march: "b87a875fdde3b52bc3935af2f32a1fe2be2963e4f9ac0e33da5058c9d9f6aa81",
    april: "73b0c8c80e2c5a4561831ad4aabbe3e52406623ec569dcaf0716c0b462876014",
    may: "df1fd63a3d0ce1a454368e732ac95e22b3c1bd4a54e1fe4c9f7a2f6ec86f3d2b",
    june: "a2789f086d4633039e5caa2bb7a37e981b8aa265ad70d05df525a20e13244869",
  };
  Object.entries(hashes).slice(0, month).forEach(([name, digest], i) =>
    readPublicFile(resolve(process.argv[2], "fiscal-year-2017-" + name + "-pcard.txt"), digest, i + 1));
} else {
  // The published November file duplicates October. Stop at the last consecutive month.
  const hashes = {
    july: "1e9810dfc96a9409b2ce867566455f9ff6f5a4faf0444db6190ed89066f744dc",
    august: "25bb326d5017d3bb056fae443ac03a5dcbc5cfd04b9971f3f4ded07848f08549",
    september: "7d0ba794e971e3ee04e3ce1836334664fd1a7c4069e45aaefd7fdb86a70d1791",
    october: "530eaac22f8fa3d11e7598c9e05128e3bdaaf3fc99aa02140a5b02bfb05cebfb",
  };
  Object.entries(hashes).slice(0, month - 6).forEach(([name, digest], i) =>
    readPublicFile(resolve(process.argv[2], "fiscal-year-2017-" + name + "-pcard.txt"), digest, i + 7));
}
const groups = [...agencies.values()].filter(rows => {
  const count = rows.filter(r => r.day >= -30 && r.day < 0).length;
  return count >= 50 && count <= 500;
});
assert.ok(groups.length);
// Compare with the previously shipped domain code on the identical rows.
const previous = prior ? "5ecdc168b088e08c305e7058452777a082c0c0ac" : "c279e1fbf8864c8962ce13ca31e961d87b36b9e0";
const bundle = await build({
  plugins: (baseline || prior) ? [{
    name: "previous-finance-models",
    setup(builder) {
      builder.onLoad({ filter: /[\\/](expenseClassification|sevenDayForecast)\.ts$/ }, ({ path }) => {
        const name = path.split(/[\\/]/).at(-1);
        return {
          loader: "ts", resolveDir: resolve(client, "src/features/finance/domain"),
          contents: execFileSync("git", ["show", previous + ":apps/client/src/features/finance/domain/" + name],
            { cwd: client, encoding: "utf8" }),
        };
      });
    },
  }] : [],
  stdin: { resolveDir: client, contents: `
    import { suggestExpenseCategory, normalizeExpenseText } from "./src/features/finance/domain/expenseClassification.ts";
    import { parseExpenseClassifierProfile } from "./src/features/finance/data/expenseClassifierProfileContract.ts";
    import { calculateSevenDayForecast } from "./src/features/finance/domain/sevenDayForecast.ts";
    window.life = { suggestExpenseCategory, normalizeExpenseText, parseExpenseClassifierProfile, calculateSevenDayForecast };
  ` },
  bundle: true, write: false, platform: "browser",
});
const browser = await chromium.launch({ channel: process.env.LIFEOS_BROWSER_CHANNEL || "msedge" });
try {
  const context = await browser.newContext({ offline: true, serviceWorkers: "block" });
  const page = await context.newPage();
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  const results = await page.evaluate(({ groups, cutoff, baseline, prior }) => {
    const { suggestExpenseCategory: suggest, normalizeExpenseText: normalize,
      parseExpenseClassifierProfile: parse, calculateSevenDayForecast: predict } = window.life;
    const score = () => ({ total: 0, suggested: 0, correct: 0 });
    const metrics = { agencies: groups.length, hybrid: score(), withoutMappings: score(),
      unseenVendor: score(), majorityCorrect: 0, missingLabelOrVendor: 0,
      prefix: score(), forecast: { extended: 0, weeks: 0, withheld: 0, spend: 0, absoluteError: 0, priorWeekError: 0, dailyError: 0 } };
    const record = (counter, prediction, actual) => {
      counter.total++;
      if (!prediction.requiresConfirmation) throw Error("Confirmation bypassed");
      if (prediction.categoryId !== null) {
        counter.suggested++;
        if (prediction.categoryId === actual) counter.correct++;
      }
    };
    const date = day => new Date(cutoff + (24 * day + 17) * 3600000);
    for (const rows of groups) {
      rows.sort((a,b) => a.day - b.day);
      const labeled = rows.filter(r => r.label && normalize(r.vendor) && r.vendor.length <= 200);
      const train = labeled.filter(r => r.day < 0).slice(-200);
      const counts = new Map(), vendors = new Map();
      for (const { vendor, label } of train) {
        counts.set(label, (counts.get(label) || 0) + 1);
        const key = normalize(vendor);
        if (!vendors.has(key)) vendors.set(key, []);
        vendors.get(key).push(label);
      }
      const majority = [...counts].sort((a,b) => b[1] - a[1])[0]?.[0];
      const categories = [...counts.keys()].map(id => ({ id, name: id, kind: "expense" }));
      // Simulate saved rules only for repeated, unambiguous vendors in the training period.
      const profile = parse({ version: 1, keywordRules: [],
        merchantMappings: [...vendors].filter(([key, labels]) =>
          key.length <= 80 && labels.length >= 2 && new Set(labels).size === 1)
          .sort((a,b) => b[1].length - a[1].length).slice(0,100)
          .map(([merchant, labels]) => ({ merchant, categoryId: labels[0] })),
        labeledExamples: train.map(r => ({ description: r.vendor, categoryId: r.label })),
      });
      const test = labeled.filter(r => r.day >= 0);
      metrics.missingLabelOrVendor += rows.filter(r => r.day >= 0).length - test.length;
      const cache = new Map();
      for (const { vendor, label } of test) {
        if (!cache.has(vendor)) {
          const input = { ...profile, categories, description: vendor };
          cache.set(vendor, [suggest(input), suggest({ ...input, merchantMappings: [] })]);
        }
        const [hybrid, model] = cache.get(vendor);
        record(metrics.hybrid, hybrid, label);
        if (hybrid.source === "description_prefix") record(metrics.prefix, hybrid, label);
        record(metrics.withoutMappings, model, label);
        if (!vendors.has(normalize(vendor))) record(metrics.unseenVendor, hybrid, label);
        if (majority === label) metrics.majorityCorrect++;
      }
      const f = metrics.forecast;
      const sum = (start, end) => rows.filter(r => r.day >= start && r.day < end)
        .reduce((total, r) => total + r.cents, 0);
      for (let start = 0; start < 28; start += 7) {
        const origin = start - 1;
        const extended = !baseline && !prior && rows.filter(r => r.day >= origin - 56 && r.day < origin).length <= 2000;
        const historyDays = extended ? 56 : 28;
        const transactions = rows.filter(r => r.day >= origin - historyDays && r.day < origin)
          .map(r => ({ kind: "expense", status: "posted", amount_minor: String(r.cents),
            occurred_at: date(r.day).toISOString() }));
        const result = predict({ transactions, historyDays, actualBalanceMinor: "0", timezone: "America/Chicago",
          asOf: date(origin), completeHistory: transactions.length <= 2000 });
        if (result.status !== "available") { f.withheld++; continue; }
        if (result.days.length !== 7) throw Error("Unexpected horizon");
        const actual = sum(start, start + 7);
        f.weeks++;
        if (result.coverage_days === 56) f.extended++;
        f.spend += actual;
        f.absoluteError += Math.abs(actual + Number(result.days[6].projected_balance_minor));
        f.priorWeekError += Math.abs(actual - sum(origin - 7, origin));
        result.days.forEach((d, i) => {
          if (d.date !== date(start + i).toISOString().slice(0,10)) throw Error("Wrong date");
          f.dailyError += Math.abs(sum(start + i, start + i + 1) + Number(d.expected_net_minor));
        });
      }
    }
    return metrics;
  }, { groups, cutoff, baseline, prior });
  assert.equal(results.forecast.weeks + results.forecast.withheld, groups.length * 4);
  assert.ok(results.forecast.spend > 0 && results.hybrid.total > 0);
  const pct = (n, d) => d ? Number((100 * n / d).toFixed(2)) : null;
  for (const s of [results.hybrid, results.withoutMappings, results.unseenVendor]) {
    s.precisionPct = pct(s.correct, s.suggested);
    s.coveragePct = pct(s.suggested, s.total);
  }
  const f = results.forecast;
  f.weeklyWapePct = pct(f.absoluteError, f.spend);
  f.baselineWapePct = pct(f.priorWeekError, f.spend);
  f.errorReductionPct = pct(f.priorWeekError - f.absoluteError, f.priorWeekError);
  console.log(JSON.stringify({ year, month, baseline, prior, ...results }));
} finally {
  await browser.close();
}
