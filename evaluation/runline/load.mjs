// Run from the repository root after pnpm run build. Each Worker uses disposable local D1.
import { spawn } from "node:child_process";
import { getPlatformProxy } from "wrangler";
import { createServer } from "node:http";
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  existsSync,
  readFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";

const work = mkdtempSync(join(tmpdir(), "runline-load-"));
const wrangler = "./node_modules/wrangler/bin/wrangler.js";
const common = [
  "--local",
  "--config",
  "dist/server/wrangler.json",
  "--persist-to",
  work,
];
const output = new URL("results/load.json", import.meta.url);
const rows = [];
const warmups = [];
const model = process.env.OLLAMA_MODEL || "qwen2.5:7b";
const ollama = process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434";
const phase = process.env.RUNLINE_LOAD_PHASE || "all";
if (!["all", "warm", "outage"].includes(phase))
  throw Error("Unknown load phase");
const environment = JSON.parse(
  readFileSync(new URL("results/environment.json", import.meta.url)),
);
const tags = await (await fetch(ollama + "/api/tags")).json();
if (tags.models.find((m) => m.name === model)?.digest !== environment.digest)
  throw Error("Model digest mismatch");

async function listen(server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return server.address().port;
}
async function benchmark(outage) {
  const stalled = createServer(() => {
    /* Keep requests pending until the application deadline. */
  });
  const upstream = outage
    ? "http://127.0.0.1:" + (await listen(stalled))
    : ollama;
  const reserve = createServer();
  const port = await listen(reserve);
  await new Promise((resolve) => reserve.close(resolve));
  const base = "http://127.0.0.1:" + port;
  const settings = join(work, "bindings.env");
  writeFileSync(
    settings,
    "OLLAMA_BASE_URL=" + upstream + "\nOLLAMA_MODEL=" + model + "\n",
  );
  const worker = spawn(
    process.execPath,
    [
      wrangler,
      "dev",
      ...common,
      "--ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--inspector-port",
      "0",
      "--env-file",
      settings,
    ],
    { stdio: "ignore", detached: true },
  );
  async function post(path, data) {
    const response = await fetch(base + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "oai-authenticated-user-id": "bench",
        "oai-authenticated-user-email": "bench@example.test",
        Origin: base,
      },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw Error("HTTP " + response.status);
    return response.json();
  }
  try {
    let ready = false;
    for (let i = 0; i < 120 && !ready; i++) {
      if (worker.exitCode !== null) throw Error("Local Worker exited");
      try {
        ready = (await fetch(base + "/api/records")).status === 401;
      } catch {}
      if (!ready) await delay(250);
    }
    if (!ready) throw Error("Worker startup timed out");
    const { id } = await post("/api/records", {
      kind: "run",
      body: {
        name: "Load fixture",
        date: "2026-10-20",
        distance: 5,
        seconds: 1500,
        source: "manual",
      },
    });
    const ask = () =>
      post("/api/insights", {
        selectedRunId: id,
        question: "What was my weekly volume?",
      });
    if (!outage) {
      const warm = performance.now();
      const response = await ask();
      warmups.push({
        elapsedMs: performance.now() - warm,
        mode: response.mode,
      });
      if (response.mode !== "ai")
        throw Error(
          "Representative warm-up failed: " + response.fallbackReason,
        );
    }
    for (const concurrency of outage ? [5] : [1, 5]) {
      let next = 0;
      await Promise.all(
        Array.from({ length: concurrency }, async () => {
          while (next < 100) {
            const sequence = ++next;
            const start = performance.now();
            let mode = "error",
              reason = null;
            try {
              const result = await ask();
              mode = result.mode;
              reason = result.fallbackReason ?? null;
            } catch {
              reason = "http_or_transport";
            }
            rows.push({
              outage,
              concurrency,
              sequence,
              elapsedMs: performance.now() - start,
              mode,
              reason,
            });
          }
        }),
      );
    }
  } finally {
    try {
      process.kill(-worker.pid, "SIGTERM");
    } catch {}
    if (outage) {
      stalled.closeAllConnections();
      stalled.close();
    }
  }
}
try {
  const proxy = await getPlatformProxy({
    configPath: "dist/server/wrangler.json",
    persist: { path: join(work, "v3") },
  });
  try {
    for (const sql of readFileSync(
      "drizzle/0000_familiar_jane_foster.sql",
      "utf8",
    ).split("--> statement-breakpoint")) {
      await proxy.env.DB.prepare(sql.trim()).run();
    }
  } finally {
    await proxy.dispose();
  }
  if (phase !== "outage") await benchmark(false);
  if (phase !== "warm") await benchmark(true);
  const prior =
    phase !== "all" && existsSync(output)
      ? JSON.parse(readFileSync(output))
      : null;
  const retained =
    prior?.rows.filter((r) => (phase === "warm" ? r.outage : !r.outage)) ?? [];
  writeFileSync(
    output,
    JSON.stringify(
      {
        model,
        digest: environment.digest,
        warmups: warmups.length ? warmups : prior?.warmups,
        rows: [...retained, ...rows],
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  rmSync(work, { recursive: true, force: true });
}
