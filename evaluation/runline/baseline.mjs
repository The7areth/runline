// The UI wrapper reads today's date for recovery. Scope the synthetic clock to
// this synchronous call so model deadlines and benchmark timers use real time.
import { mock } from "node:test";
import { answerTraining } from "../../lib/intelligence.ts";
export function baselineAnswer(c) {
  mock.timers.enable({
    apis: ["Date"],
    now: Date.parse(c.asOf + "T12:00:00Z"),
  });
  try {
    return answerTraining(c.question, c.runs, c.runs[0], c.checks);
  } finally {
    mock.timers.reset();
  }
}
