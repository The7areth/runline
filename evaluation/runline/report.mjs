import { readFileSync, writeFileSync } from "node:fs";
import { randomInt } from "node:crypto";
import { baselineAnswer } from "./baseline.mjs";
import { score } from "./score.mjs";
const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
const save = (name, data) =>
  writeFileSync(
    new URL("results/" + name, import.meta.url),
    JSON.stringify(data, null, 2) + "\n",
  );
const cases = JSON.parse(read("holdout.json"));
const rows = read("results/trials.jsonl").trim().split("\n").map(JSON.parse);
const meta = JSON.parse(read("results/environment.json"));
const lookup = new Map(cases.map((c) => [c.id, c]));
if (
  rows.length !== 180 ||
  new Set(rows.map((r) => r.fixtureId + "/" + r.repeat)).size !== 180
)
  throw Error("Incomplete trial matrix");
for (const row of rows) {
  if (
    !lookup.has(row.fixtureId) ||
    ![1, 2, 3].includes(row.repeat) ||
    row.fixtureHash !== meta.fixtureHash ||
    row.modelDigest !== meta.digest
  )
    throw Error("Incompatible trial record");
}
const counted = (rows, key) =>
  rows.reduce((a, r) => {
    const k = key(r);
    a[k] = (a[k] ?? 0) + 1;
    return a;
  }, {});
const scored = rows.map((r) => {
  const c = lookup.get(r.fixtureId);
  const { answer, baseline, ...record } = r;
  if (baseline !== baselineAnswer(c))
    throw Error("Baseline differs under the frozen analysis date: " + c.id);
  const modelAttempted = !["raceLimits", "unsupported", "noEvidence"].includes(
    record.fallbackReason,
  );
  const firstResponseSchemaValid = modelAttempted
    ? record.mode === "ai" ||
      ["intent", "selection", "takeaway"].includes(record.fallbackReason)
    : null;
  return {
    ...record,
    modelAttempted,
    firstResponseSchemaValid,
    validatorAccepted: record.mode === "ai",
    scorerVersion: "synthetic-claims-v1",
    scores: score(c, answer),
    baselineScores: score(c, baseline),
  };
});
writeFileSync(
  new URL("results/evaluations.jsonl", import.meta.url),
  scored.map((r) => JSON.stringify(r)).join("\n") + "\n",
);
function totals(records) {
  return records.reduce(
    (a, s) => ({
      numeric: a.numeric + s.numericClaims,
      unsupported: a.unsupported + s.unsupportedNumeric,
      caveats: a.caveats + s.requiredCaveats,
      missing: a.missing + s.missingCaveats.length,
      badComparisons: a.badComparisons + s.unsupportedComparisons.length,
      leading: a.leading + Number(s.leadingMatch),
    }),
    {
      numeric: 0,
      unsupported: 0,
      caveats: 0,
      missing: 0,
      badComparisons: 0,
      leading: 0,
    },
  );
}
const baseline = totals(
  scored.filter((r) => r.repeat === 1).map((r) => r.baselineScores),
);
const byMode = Object.fromEntries(
  ["ai", "deterministic"].map((mode) => [
    mode,
    totals(scored.filter((r) => r.mode === mode).map((r) => r.scores)),
  ]),
);
const attempted = rows.filter(
  (r) =>
    !["raceLimits", "unsupported", "noEvidence"].includes(r.fallbackReason),
);
const accepted = rows.filter((r) => r.mode === "ai").length;
const schemaValid = attempted.filter(
  (r) =>
    r.mode === "ai" ||
    ["selection", "intent", "takeaway"].includes(r.fallbackReason),
).length;
const load = JSON.parse(read("results/load.json"));
const p95 = (a) =>
  a.length
    ? a.map((r) => r.elapsedMs).sort((a, b) => a - b)[
        Math.ceil(0.95 * a.length) - 1
      ]
    : null;
const loads = [];
for (const [outage, concurrency] of [
  [false, 1],
  [false, 5],
  [true, 5],
]) {
  const sample = load.rows.filter(
    (r) => r.outage === outage && r.concurrency === concurrency,
  );
  if (sample.length !== 100) throw Error("Incomplete latency sample");
  loads.push({
    outage,
    concurrency,
    n: sample.length,
    p95Ms: p95(sample),
    aiP95Ms: p95(sample.filter((r) => r.mode === "ai")),
    modes: counted(sample, (r) => r.mode),
    reasons: counted(sample, (r) => r.reason ?? "accepted"),
  });
}
const totalsCandidate = totals(scored.map((r) => r.scores));
const summary = {
  environment: meta,
  datasetSize: cases.length,
  trials: rows.length,
  attempted: attempted.length,
  schemaValid,
  accepted,
  fallbackReasons: counted(
    rows.filter((r) => r.mode !== "ai"),
    (r) => r.fallbackReason,
  ),
  baseline,
  byMode,
  candidate: totalsCandidate,
  loads,
  byCategory: Object.fromEntries(
    [...new Set(cases.map((c) => c.group))].map((g) => [
      g,
      counted(
        rows.filter((r) => lookup.get(r.fixtureId).group === g),
        (r) => r.fallbackReason ?? "accepted",
      ),
    ]),
  ),
  usage: {
    inputTokens: 0,
    outputTokens: 0,
    withUsage: 0,
    missingUsage: 0,
    apiCostUsd: 0,
    costPerAcceptedUsd: accepted ? 0 : null,
    operatingCostUsd: null,
  },
  gates: {
    numeric: totalsCandidate.numeric > 0 && totalsCandidate.unsupported === 0,
    schema: schemaValid / attempted.length >= 0.98,
    grounding:
      totalsCandidate.missing === 0 && totalsCandidate.badComparisons === 0,
    latency:
      loads[1].p95Ms <= 4000 &&
      Boolean(loads[1].modes.ai) &&
      !loads[1].modes.error,
    outage: loads[2].p95Ms <= 5500 && loads[2].reasons.timeout === 100,
    human: null,
  },
};
for (const r of attempted) {
  if (r.inputTokens === null || r.outputTokens === null)
    summary.usage.missingUsage++;
  else {
    summary.usage.withUsage++;
    summary.usage.inputTokens += r.inputTokens;
    summary.usage.outputTokens += r.outputTokens;
  }
}
save("evaluation.json", { contractVersion: 1, summary, trials: scored });
if (process.env.RUNLINE_REVIEW_KEY_PATH) {
  const pairs = [],
    key = [];
  const first = rows.filter((r) => r.repeat === 1);
  for (const r of first) {
    const c = lookup.get(r.fixtureId);
    const answer = [
      r.answer.takeaway,
      ...r.answer.evidence.map((f) => f.title + "\n" + f.detail),
      ...r.answer.caveats,
    ].join("\n\n");
    const flip = randomInt(2) === 1;
    pairs.push({
      id: c.id,
      question: c.question,
      history: {
        runs: c.runs,
        checkins: c.checks,
        asOf: c.asOf,
        coverage: c.coverage,
      },
      A: flip ? answer : r.baseline,
      B: flip ? r.baseline : answer,
      A_directly_answers: null,
      B_directly_answers: null,
      preference: null,
      notes: "",
    });
    key.push({ id: c.id, candidate: flip ? "A" : "B", repeat: 1 });
  }
  writeFileSync(
    process.env.RUNLINE_REVIEW_KEY_PATH,
    JSON.stringify(key, null, 2) + "\n",
    { flag: "wx", mode: 0o600 },
  );
  save("blinded-review.json", pairs);
}
console.log(JSON.stringify(summary, null, 2));
