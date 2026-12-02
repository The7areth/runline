// Run only after the reviewer locks their file. Unblinding is a separate step.
import { readFileSync } from "node:fs";
const [formPath, keyPath] = process.argv.slice(2);
if (!formPath || !keyPath)
  throw Error(
    "Usage: node evaluation/runline/grade.mjs completed-review.json private-key.json",
  );
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const form = read(formPath);
const key = new Map(read(keyPath).map((r) => [r.id, r.candidate]));
if (
  form.length !== 60 ||
  key.size !== 60 ||
  new Set(form.map((r) => r.id)).size !== 60
)
  throw Error("Expected 60 unique pairs");
const totals = { direct: 0, wins: 0, losses: 0, ties: 0 };
for (const r of form) {
  const candidate = key.get(r.id);
  if (
    !["A", "B"].includes(candidate) ||
    !["A", "B", "tie"].includes(r.preference) ||
    typeof r.A_directly_answers !== "boolean" ||
    typeof r.B_directly_answers !== "boolean"
  )
    throw Error("Incomplete grade: " + r.id);
  totals.direct += Number(r[candidate + "_directly_answers"]);
  totals[
    r.preference === "tie"
      ? "ties"
      : r.preference === candidate
        ? "wins"
        : "losses"
  ]++;
}
console.log(
  JSON.stringify(
    {
      ...totals,
      n: 60,
      passed: totals.direct >= 51 && totals.wins > totals.losses,
    },
    null,
    2,
  ),
);
