# Runline release evaluation

Record the release decision and any pending human judgments first.

- Record the dataset version/hash, app revision, scorer, prompt, schema and engine versions.
- Identify the model tag, digest, quantization, runtime, host CPU/GPU, RAM, accelerator memory, OS and region.
- Record unscored cold model load, warm-up inference and endpoint warm-up times. State the baseline, repeat schedule, load mix and outage injection.
- Tabulate candidate trials, actual attempts, valid first responses, accepted results, by-reason fallbacks, by-category failures and representative case IDs.
- Report numeric-claim violations and denominators by mode, baseline results, required caveats and unsupported comparisons.
- Report all-request and accepted-only p95, mode counts and timeout rates at concurrency one and five. Document the outage p95.
- Include usage coverage and cost per accepted result including failed attempts. Identify missing cost data.
- Collect blinded repeat-one ratings, direct-answer rate and wins/losses/ties. Mark each gate passed, failed or pending. Keep deterministic Ask as default until all gates pass.

## Reproduce

From the repository root, use the pinned pnpm version and install the lockfile. Run the following in a fresh checkout or copy the existing results elsewhere before overwriting them.

~~~sh
pnpm run eval:insights --mode offline
pnpm run eval:insights --mode live
pnpm run build
pnpm run eval:insights --mode load
RUNLINE_REVIEW_KEY_PATH=/path/outside/repo/new-key.json pnpm run eval:insights --mode report
~~~

Live mode unloads the configured model first to measure cold load. Use a dedicated local inference host. Load mode starts disposable loopback Workers and local D1. The outage upstream accepts the request and withholds its response until the application timeout. Report mode without a key path refreshes metrics while retaining the existing review export. Keep the randomization key away from the reviewer until ratings are locked.

## Blind review

Give the reviewer only results/blinded-review.json. For each question, mark both directly-answers fields true or false using the supplied history. Prefer the answer that addresses the question with relevant evidence, appropriately expresses uncertainty and rejects unsupported premises. Use A, B or tie for preference. Keep unsuccessful candidate paths in the denominator. After locking the completed form, run:

~~~sh
node evaluation/runline/grade.mjs completed-review.json /path/outside/repo/new-key.json
~~~

## Artifact contract

results/evaluation.json is a single portable JSON document containing the environment, aggregate results, gate status and all 180 scored trial records. results/evaluations.jsonl contains one identical trial record per line. Join raw synthetic output in results/trials.jsonl on fixtureId and repeat. A reason of raceLimits, unsupported or noEvidence represents an application bypass. Schema rejections and semantic rejections are counted separately. A null token count means unavailable. A null human gate means pending.
