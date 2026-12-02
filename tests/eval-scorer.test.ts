import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { score } from "../evaluation/runline/score.mjs";

const [fixture] = JSON.parse(
  readFileSync(
    new URL("../evaluation/runline/holdout.json", import.meta.url),
    "utf8",
  ),
);
const volume = (detail: string) => ({
  mode: "ai",
  takeaway: "Recorded weekly distance increased.",
  evidence: [{ title: "Recent running volume", detail }],
  caveats: [],
});

test("numeric scorer binds a value to its unit, date, and finding", () => {
  const detail = "16.0 km across 2 runs in the seven days ending 2026-10-20.";
  assert.equal(score(fixture, volume(detail)).numericClaims, 4);
  assert.equal(score(fixture, volume(detail)).unsupportedNumeric, 0);
  for (const wrong of [
    detail.replace("km", "mi"),
    detail.replace("10-20", "10-19"),
    detail.replace("16.0", "8.0"),
  ]) {
    assert.ok(score(fixture, volume(wrong)).unsupportedNumeric > 0);
  }
});

test("scorer detects an absent caveat and an unjustified causal conclusion", () => {
  const result = score(fixture, {
    ...volume(""),
    takeaway: "Your shoes made you faster.",
  });
  assert.ok(result.missingCaveats.includes("partialSplits"));
  assert.equal(result.unsupportedComparisons.length, 1);
});
