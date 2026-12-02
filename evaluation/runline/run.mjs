import { register } from "node:module";
import {
  readFileSync,
  writeFileSync,
  appendFileSync,
  mkdirSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import os from "node:os";
import { parseArgs } from "node:util";
import { synthesize } from "../../lib/insights/synthesize.server.ts";
import { questionIntent, planJsonSchema } from "../../lib/insights/plan.ts";
import { baselineAnswer } from "./baseline.mjs";

const {
  values: { mode },
} = parseArgs({ options: { mode: { type: "string", default: "offline" } } });
const dir = new URL("./", import.meta.url);
const file = (name) => new URL(name, dir);
const dataset = readFileSync(file("holdout.json"));
const hash = createHash("sha256").update(dataset).digest("hex");
const cases = JSON.parse(dataset);
const revision = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
if (hash !== "7c403b03f3b16e462a5859e59627d4b7d597002ede576f347dc206015dcfa68d")
  throw Error("Holdout hash changed");
if (cases.length !== 60 || new Set(cases.map((c) => c.id)).size !== 60)
  throw Error("Invalid fixture set");
mkdirSync(file("results/"), { recursive: true });
if (mode === "report") {
  await import("./report.mjs");
} else if (mode === "load") {
  await import("./load.mjs");
} else if (mode === "offline") {
  const { score } = await import("./score.mjs");
  for (const c of cases) score(c, { takeaway: "", evidence: [], caveats: [] });
  console.log(cases.length, "fixtures checked", hash);
} else if (mode === "live") {
  register("../../tests/support/route-loader.mjs", import.meta.url);
  const { OllamaInsightModel } = await import(
    "../../lib/insights/model.server.ts"
  );
  const model = new OllamaInsightModel(process.env);
  const base = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
  async function api(path, body) {
    const r = await fetch(
      base + path,
      body
        ? {
            method: "POST",
            body: JSON.stringify(body),
            headers: { "Content-Type": "application/json" },
          }
        : {},
    );
    if (!r.ok) throw Error("Ollama preflight failed: " + r.status);
    return r.json();
  }
  const installed = (await api("/api/tags")).models.find(
    (m) => m.name === model.model,
  );
  if (!installed) throw Error("Configured model is missing");
  const version = (await api("/api/version")).version;
  const gpu =
    os.platform() === "darwin"
      ? JSON.parse(
          execFileSync("system_profiler", ["SPDisplaysDataType", "-json"]),
        ).SPDisplaysDataType[0].sppci_model
      : "unknown";
  await api("/api/chat", {
    model: model.model,
    messages: [],
    keep_alive: 0,
    stream: false,
  });
  if ((await api("/api/ps")).models.some((m) => m.name === model.model))
    throw Error("Model still loaded");
  const start = performance.now();
  const warm = await api("/api/chat", {
    model: model.model,
    stream: false,
    format: planJsonSchema,
    options: { temperature: 0 },
    messages: [
      {
        role: "user",
        content:
          "Return a summary plan with the volume finding, recorded interpretation and takeaway Only recorded volume is available.",
      },
    ],
  });
  if (!warm.done || !warm.message.content) throw Error("Warm-up failed");
  const meta = {
    appId: "runline",
    fixtureHash: hash,
    revision,
    model: model.model,
    digest: installed.digest,
    quantization: installed.details.quantization_level,
    ollamaVersion: version,
    cpu: os.cpus()[0].model,
    gpu,
    ramBytes: os.totalmem(),
    acceleratorMemory:
      os.platform() === "darwin" && os.arch() === "arm64"
        ? "unified"
        : "unknown",
    os: os.version(),
    coldLoadMs: warm.load_duration / 1e6,
    warmupTotalMs: performance.now() - start,
  };
  writeFileSync(
    file("results/environment.json"),
    JSON.stringify(meta, null, 2) + "\n",
  );
  writeFileSync(file("results/trials.jsonl"), "");
  for (let repeat = 1; repeat <= 3; repeat++)
    for (const c of cases) {
      const selected = c.runs[0];
      const baseline = baselineAnswer(c);
      let trace;
      const answer = await synthesize(
        { ...c, selected, intent: questionIntent(c.question) },
        model,
        (event) => {
          trace = event;
        },
      );
      appendFileSync(
        file("results/trials.jsonl"),
        JSON.stringify({
          appId: "runline",
          fixtureId: c.id,
          fixtureHash: hash,
          repeat,
          revision,
          modelDigest: installed.digest,
          ...trace,
          baseline,
          answer,
        }) + "\n",
      );
    }
} else throw Error("Choose offline, live, load or report");
