# Runline release evaluation · December 2, 2026

**Decision: keep AI opt-in.** Human usefulness grading is pending. The first review pair for each question is fixed to repeat one, including deterministic fallbacks.

| SPEC gate | Observed | Decision |
|---|---|---|
| Zero unsupported numeric claims | 0/738 candidate claims | Pass |
| First-response schema validity ≥98% | 177/177 actual Ollama calls (100.0%) | Pass |
| Zero unsupported comparisons and all required caveats | 0 unsupported, 744/744 caveat obligations met | Pass |
| ≥85% directly answered; paired wins exceed losses | 60 blinded pairs prepared; ratings and wins/losses/ties unavailable | Pending |
| Warm p95 ≤4 s at concurrency five | 5.016 s across 100 requests | Fail |
| Timeout fallback p95 ≤5.5 s at concurrency five | 5.021 s; 100/100 timeout fallbacks | Pass |
| Cost per accepted answer disclosed | $0 local API fees / 171 accepted answers. Electricity and hardware operating cost unmeasured. | Reported |

## Holdout outcomes

The dataset contains 60 distinct questions in six equal primary groups, with deliberately shared history patterns and secondary tie, coverage, future-date and unsupported-premise cases. All histories are synthetic. The deterministic UI baseline was scored for every repeat and is tabulated once per unique question. The live candidate used the merged Ask orchestrator, Ollama adapter, deadline, validator and renderer. Fixture history was supplied in memory for this fixed-date replay. HTTP load testing used the packaged Worker and local D1.

| Path | Outcomes | Unsupported numerical claims / displayed | Required caveats present | Acceptable leading finding |
|---|---:|---:|---:|---:|
| Deterministic UI baseline | 60 | 0/740 | 132/248 | 42/60 |
| Accepted AI | 171 | 0/696 | 708/708 | 168/171 |
| Candidate fallback or bypass | 9 | 0/42 | 36/36 | 6/9 |

There were **171/177 validator acceptances (96.6%)** and **9/180 fallback outcomes (5.0%)**. Each bypass is included in the candidate denominator. Repeating a question measures within-case behavior and does not increase the number of independent histories. The baseline commonly presents only the limitations attached to its selected findings. The caveat scorer applies the full fixture-level obligation to both paths. Leading-finding agreement is diagnostic and cannot replace the blinded usefulness grade.

### Failure examples

- **partial-06**, “Can partial splits tell me about the whole run?” and **partial-07**, “What do my splits show before data ends?” Each produced a valid first-response schema on all three repeats. Each takeaway failed the whole-sentence validator. The operator received deterministic evidence. The production interface exposes the reason code and final answer; the rejected text was not captured.
- **partial-08**, “Did I finish faster according to the splits?” The word “finish” routed the request to race limits before the split rule. All three trials returned race-limit text without a model call. The independent label expected split evidence.
- See results/evaluation.json for every category and results/trials.jsonl for every final response. No trial was excluded or retried.

## Endpoint benchmark

| Path | Concurrency | Requests | All-request p95 | Accepted-only p95 | Accepted | Outcomes |
|---|---:|---:|---:|---:|---:|---|
| Warm Ollama | 1 | 100 | 1.755 s | 1.755 s | 100 | {"accepted": 100} |
| Warm Ollama | 5 | 100 | 5.016 s | 5.007 s | 9 | {"accepted": 9, "timeout": 91} |
| Provider timeout | 5 | 100 | 5.021 s | unavailable | 0 | {"timeout": 100} |

Each warm sample replays the same weekly-volume request and synthetic record against the packaged Worker on loopback. Each load level used continuously occupied clients. All-request p95 uses nearest rank and includes fallbacks. At concurrency five, time spent waiting for local inference counts toward the same five-second deadline as generation. Differences between concurrency levels are consistent with shared local inference capacity; queue waiting time was not instrumented separately. The load sample is narrower than the 60-question quality sample.

For the outage run, a local HTTP server accepted connections and withheld its response. Its 100 requests exercised the production abort and fallback path at concurrency five. The unscored cold model load was 4.583 s; the entire cold representative inference was 11.168 s, including model loading. A separate successful packaged-endpoint warm-up preceded the warm load samples.

## Environment and scoring

- App baseline 7e0cd57; immutable fixture commit f252196. Evaluated source revision f2521967f0763eb8e1282bdd582a38112cdd4c16. SHA-256 of holdout.json: 7c403b03f3b16e462a5859e59627d4b7d597002ede576f347dc206015dcfa68d.
- Ollama 0.40.18, qwen2.5:7b (Q4_K_M); model digest 845dbda0ea48ed749caafd9e6037047aa19acfcfd82e704d7ca97d631a0b697e. CPU and GPU: Apple M5 / Apple M5. RAM: 16 GiB unified. Local macOS, Darwin Kernel Version 27.2.0. No remote inference region.
- Prompt runline-plan-1, schema 1, evidence engine 1, scorer synthetic-claims-v1. Temperature zero, one call per eligible request, no retries. Unit tests and load records use no personal runner data.
- 22,893 input and 8,547 output tokens reported across 177/177 attempted calls, including semantic rejections. Missing usage on 0 attempted calls. The local API fee basis is zero on this test date.
- The numerical denominator counts dates, clock values, digits and spelled-out quantities in the visible takeaway, finding detail and caveats (including repeated values). A malformed numerical clause conservatively fails all its numeric tokens. Each clause is checked against fixture-specific role, period, value and unit. Internal source arrays are excluded because the Ask panel does not display them. Candidate sentence and evidence comparisons are checked against the synthetic oracle. This is a controlled-vocabulary scorer; arbitrary language and causal usefulness still require human review.
- Baseline strings were verified byte-for-byte under each fixture's fixed analysis date. Schema-stage success is reconstructed from first-response validation outcomes. Semantic rejection counts as schema-valid; a timeout or malformed response counts as unsuccessful.
- For reproduction, artifact layout, grading instructions and the rollback decision, see REPORT_TEMPLATE.md. Keep deterministic Ask selected until promotion criteria are met. Preserve this dataset for regression after inspection and use fresh cases for a new release claim.
