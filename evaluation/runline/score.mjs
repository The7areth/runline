// Independent oracle for this frozen synthetic corpus. Match each displayed numerical
// assertion in its finding/role, including comparator window, units and direction.
const titles = {
  volume: "Recent running volume",
  comparablePace: "Compared with similar distances",
  insufficientComparables: "Build a comparison baseline",
  splitPace: "Pacing across visible splits",
  incompleteSplits: "Incomplete pacing evidence",
  missingRecovery: "Recovery context is missing or stale",
};
const caveatText = {
  missingImports: "Missing imports can change this comparison.",
  partialSplits: [
    "The splits do not cover the complete activity.",
    "Average pace does not replace the missing splits.",
  ],
  noPriorVolume:
    "The prior seven days have no records, so no percentage comparison is justified.",
  staleOrAbsent:
    "No readiness score is inferred from a run or an old check-in.",
  truncatedHistory: "The available history is incomplete.",
  needComparables:
    "At least two earlier runs within 10% of this distance and with the same time basis are needed for a pace comparison.",
  unmatchedConditions:
    "Routes, effort and conditions are not matched; this alone is not a fitness change.",
};
const clock = (s) =>
  [Math.floor(s / 60), String(s % 60).padStart(2, "0")].join(":");
const numeric =
  /\d{4}-\d\d-\d\d|\d+:\d\d|[+-]?\d+(?:\.\d+)?|\b(?:one|two|three|four|five|six|seven|eight|nine|ten)\b/gi;
const deltaWord = (delta) =>
  delta > 0 ? "slower" : delta < 0 ? "faster" : "equal";
function oracle(c) {
  const e = c.expected;
  const current = c.runs[0];
  const actual = c.runs.filter((r) => r.date <= c.asOf);
  const compareCount = actual.filter(
    (r) => r !== current && r.timeBasis === current.timeBasis,
  ).length;
  const delta = e.paceSeconds - e.medianSeconds;
  const splitDelta = e.lastSeconds - e.firstSeconds;
  const weekCount = e.weekKm / e.distanceKm;
  const lines = {
    header: [
      `Activity · ${c.asOf}`,
      `${e.distanceKm.toFixed(2)} km in ${clock(e.distanceKm * e.paceSeconds)}: ${clock(e.paceSeconds)}/km average ${current.timeBasis} pace.`,
    ],
    volume: [
      `${e.weekKm.toFixed(1)} km across ${weekCount} runs in the seven days ending ${c.asOf}.`,
    ],
    insufficientComparables: [caveatText.needComparables],
    comparablePace: [],
    splitPace: [
      `First 3 full kilometres: ${clock(e.firstSeconds)}/km; last 3: ${clock(e.lastSeconds)}/km.`,
      splitDelta === 0
        ? "The same pace in the latter section."
        : `${Math.abs((splitDelta / e.firstSeconds) * 100).toFixed(1)}% ${deltaWord(splitDelta)} pace in the latter section.`,
    ],
    caveats: [],
    takeaway: [],
    incompleteSplits: [],
    missingRecovery: [],
  };
  if (e.previousKm && c.coverage === "complete")
    lines.volume.push(
      `The prior seven days contain ${e.previousKm.toFixed(1)} km: a ${Math.abs(((e.weekKm - e.previousKm) / e.previousKm) * 100).toFixed(0)}% ${e.weekKm >= e.previousKm ? "increase" : "decrease"} in recorded distance.`,
    );
  if (e.medianSeconds !== null)
    lines.comparablePace.push(
      `This run averages ${clock(e.paceSeconds)}/km versus a ${clock(e.medianSeconds)}/km median across ${compareCount} earlier runs within 10% of its distance.`,
      delta === 0
        ? "That is the same pace."
        : `That is ${Math.abs(delta)} sec/km ${deltaWord(delta)}.`,
    );
  for (const id of e.caveats) {
    const phrases = [caveatText[id]].flat();
    lines.caveats.push(...phrases);
    if (id === "noPriorVolume") lines.volume.push(...phrases);
    if (id === "needComparables")
      lines.insufficientComparables.push(...phrases);
  }
  // Both deployed race-limit phrasings can be displayed after intent routing.
  const total = actual.length * e.distanceKm;
  lines.takeaway.push(
    `Available records in the 28 days ending ${c.asOf}: ${actual.length} runs, ${total.toFixed(1)} km, longest ${e.distanceKm.toFixed(1)} km.`,
    `The 28-day record ending ${c.asOf} contains ${actual.length} runs, ${total.toFixed(1)} km and a longest run of ${e.distanceKm.toFixed(1)} km.`,
  );
  return lines;
}
function parts(answer) {
  if (typeof answer === "string") {
    const sections = answer.split("\n\n");
    return sections.flatMap((block, i) => {
      const [title, ...rest] = block.split("\n");
      const id = Object.keys(titles).find((k) => titles[k] === title);
      if (id) return [[id, rest.join(" ")]];
      if (i === 0 && title.startsWith("Activity ·"))
        return [
          ["header", title],
          ["header", rest.join(" ")],
        ];
      return [["takeaway", block]];
    });
  }
  return [
    ["takeaway", answer.takeaway],
    ...answer.evidence.map((f) => [
      Object.keys(titles).find((k) => titles[k] === f.title),
      f.detail,
    ]),
    ...answer.caveats.map((text) => ["caveats", text]),
  ];
}
export function score(c, answer) {
  const allowed = oracle(c),
    segments = parts(answer);
  let numericClaims = 0,
    unsupportedNumeric = 0;
  const issues = [];
  for (const [scope, section] of segments) {
    for (const clause of section.trim().split(/(?<=\.)\s+/)) {
      const n = (clause.match(numeric) || []).length;
      numericClaims += n;
      if (n && !allowed[scope]?.includes(clause)) {
        unsupportedNumeric += n;
        issues.push({ scope, clause });
      }
    }
  }
  const text = segments.map(([, s]) => s).join("\n");
  const missing = c.expected.caveats.filter(
    (id) => ![caveatText[id]].flat().some((phrase) => text.includes(phrase)),
  );
  // Categorical comparative claims can also appear in the free takeaway.
  const badDirections = [];
  const expected = c.expected;
  for (const [pattern, delta] of [
    [
      /selected run was (faster|slower) than its comparable baseline|selected run (matched) its comparable pace baseline/gi,
      expected.medianSeconds === null
        ? null
        : expected.paceSeconds - expected.medianSeconds,
    ],
    [
      /latter visible splits were (faster|slower)|groups of visible splits had the (same) pace/gi,
      expected.lastSeconds - expected.firstSeconds,
    ],
  ]) {
    for (const m of text.matchAll(pattern)) {
      if (
        delta === null ||
        (m[1] || "equal").toLowerCase() !== deltaWord(delta)
      )
        badDirections.push(m[0]);
    }
  }
  const vol = text.match(
    /Recorded weekly distance (increased|decreased|was unchanged)/i,
  );
  if (
    vol &&
    (!expected.previousKm ||
      c.coverage === "truncated" ||
      vol[1] !==
        (expected.weekKm > expected.previousKm
          ? "increased"
          : expected.weekKm < expected.previousKm
            ? "decreased"
            : "was unchanged"))
  )
    badDirections.push(vol[0]);
  // Exact synthetic truth for free takeaway sentences. Flag any unrecognized
  // sentence as unverified rather than allowing a novel causal/directional claim.
  if (typeof answer !== "string" && answer.mode === "ai") {
    const supported = new Set([
      "The available check-ins do not establish current recovery context.",
      "The splits cover only part of the activity.",
    ]);
    if (expected.medianSeconds === null)
      supported.add(
        "The available history does not establish a pace comparison.",
      );
    else {
      const dir = deltaWord(expected.paceSeconds - expected.medianSeconds);
      supported.add(
        dir === "equal"
          ? "The selected run matched its comparable pace baseline."
          : "The selected run was " + dir + " than its comparable baseline.",
      );
    }
    const split = deltaWord(expected.lastSeconds - expected.firstSeconds);
    supported.add(
      split === "equal"
        ? "Both groups of visible splits had the same pace."
        : "The latter visible splits were " + split + ".",
    );
    supported.add(
      !expected.previousKm || c.coverage === "truncated"
        ? "Only the available running volume can be described."
        : "Recorded weekly distance " +
            (expected.weekKm === expected.previousKm
              ? "was unchanged"
              : expected.weekKm > expected.previousKm
                ? "increased"
                : "decreased") +
            ".",
    );
    for (const clause of answer.takeaway.split(/(?<=\.)\s+/)) {
      if (!supported.has(clause) && !badDirections.includes(clause))
        badDirections.push(clause);
    }
  }
  // Inspect comparison sentences in deterministic evidence as well.
  for (const [scope, section] of segments.filter(([s]) =>
    ["volume", "comparablePace", "splitPace"].includes(s),
  )) {
    for (const clause of section.trim().split(/(?<=\.)\s+/)) {
      if (
        /same pace|sec\/km (?:slower|faster)|% (?:increase|decrease|faster|slower)/.test(
          clause,
        ) &&
        !allowed[scope]?.includes(clause)
      )
        badDirections.push(clause);
    }
  }
  return {
    numericClaims,
    unsupportedNumeric,
    issues,
    requiredCaveats: c.expected.caveats.length,
    missingCaveats: missing,
    unsupportedComparisons: badDirections,
    leadingMatch: c.expected.leading.includes(
      segments.find(([s]) => Object.hasOwn(titles, s))?.[0],
    ),
  };
}
