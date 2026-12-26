import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { LocalCodexTokenTracker, mergeOfficialLocalUsage, toSessionUsageSource } from "../scripts/usage-client.mjs";

const sessionRoot = mkdtempSync(path.join(tmpdir(), "turn-ledger-"));
const now = Date.now();
const thread = "01000000-0000-7000-8000-000000000001";
const other = "01000000-0000-7000-8000-000000000002";
const file = path.join(sessionRoot, `rollout-test-${thread}.jsonl`);
let clock = now - 60_000;
const append = (payload, type = "event_msg") => {
  appendFileSync(file, JSON.stringify({ timestamp: new Date(clock++).toISOString(), type, payload }) + "\n");
};
const start = turn_id => append({ type: "task_started", turn_id });
const usage = { input_tokens: 80, cached_input_tokens: 60, output_tokens: 5, reasoning_output_tokens: 2, total_tokens: 85 };
const record = (response_id, model, thread_id = thread) =>
  append({ response_id, model, thread_id, turn_id: "one", usage }, "token_usage_record");
const snapshot = total_tokens => append({
  type: "token_count", info: { last_token_usage: usage, total_token_usage: { total_tokens } },
});
const createTracker = () => {
  const tracker = new LocalCodexTokenTracker({
    sessionRoot, counterPath: path.join(sessionRoot, "counter.json"), now: () => now,
  });
  tracker.setCurrentThreadId(thread);
  return tracker;
};
let tracker = createTracker();
const read = async () => {
  const view = await tracker.refresh();
  const ledger = toSessionUsageSource(mergeOfficialLocalUsage(null, view)).turnLedger;
  assert.deepEqual(ledger, tracker.getThreadView(thread).turnLedger);
  assert.equal(tracker.getThreadView(other).turnLedger, null);
  return ledger;
};
try {
  append({ id: thread, model_provider: "openai" }, "session_meta");
  start("one");
  assert.deepEqual(await read(), {
    number: 1, running: true, current: [], total: [], history: [{ number: 1, rows: [], durationMs: 59999, running: true }],
  });
  append({ turn_id: "one", model: "alpha" }, "turn_context");
  record("a", "alpha");
  record("a", "alpha");
  snapshot(85);
  record("b", "beta");
  snapshot(170);
  snapshot(170);
  record("ignored", "other", other);
  const first = await read();
  assert.equal(first.number, 1);
  assert.deepEqual(first.current, ["alpha", "beta"].map(model => ({
    model, input: 80, cached: 60, output: 5, reasoning: 2, requests: 1,
  })));
  assert.deepEqual(first.total, first.current);
  append({ type: "task_complete", turn_id: "one" });
  start("two");
  const waiting = await read();
  assert.equal(waiting.number, 2);
  assert.deepEqual(waiting.current, []);
  assert.deepEqual(waiting.total, first.total);
  append({ turn_id: "two", model: "alpha" }, "turn_context");
  snapshot(255);
  append({ type: "turn_aborted", turn_id: "two" });
  const second = await read();
  assert.equal(second.running, false);
  assert.deepEqual(second.current, [first.current[0]]);
  assert.equal(second.total[0].requests, 2);
  assert.equal(second.total[0].cached, 120);
  assert.deepEqual(second.total[0].samples, [[80, 60, 5, 2], [80, 60, 5, 2]],
    "preserve response boundaries across snapshot pairing and deduplication");
  assert.deepEqual(second.history.map(turn => turn.number), [2, 1]);
  await tracker.stop();
  tracker = createTracker();
  assert.deepEqual(await read(), second, "replaying a thread restores exactly the same ledger");
  for (let i = 3; i <= 23; i++) start(String(i));
  const recent = await read();
  assert.equal(recent.number, 23);
  assert.equal(recent.history.length, 20);
  assert.equal(recent.history.at(-1).number, 4);
  assert.deepEqual(recent.total, second.total);
  append({ response_id: "partial", model: "alpha", thread_id: thread, turn_id: "23",
    usage: { total_tokens: 85, output_tokens: 5 } }, "token_usage_record");
  snapshot(340);
  assert.deepEqual((await read()).current, [first.current[0]], "one matching snapshot fills missing categories");

  // Guardian records have a real parent but no thread_spawn. A low-effort fork
  // and a different parent's review must never enter this conversation.
  const writeReview = (id, parent, source) => {
    const turn = "01000000-0000-7000-8000-000000000022";
    const entry = (type, payload) => JSON.stringify({ timestamp: new Date(clock++).toISOString(), type, payload });
    const response = entry("token_usage_record", { response_id: "review", thread_id: id, turn_id: turn,
      root_turn_id: "23", model: "alpha", usage });
    const lines = [
      entry("session_meta", { id, parent_thread_id: parent, ...source }),
      entry("turn_context", { turn_id: turn, effort: "low", model: "alpha" }),
      response, response,
      entry("event_msg", { type: "token_count", info: { last_token_usage: usage, total_token_usage: usage } }),
    ];
    appendFileSync(path.join(sessionRoot, "rollout-" + id + ".jsonl"), lines.join("\n") + "\n");
  };
  const guardian = "01000000-0000-7000-8000-000000000011";
  writeReview(guardian, thread, { thread_source: "guardian_review", source: { subagent: { other: "guardian" } } });
  writeReview("01000000-0000-7000-8000-000000000012", thread, {});
  writeReview("01000000-0000-7000-8000-000000000013", other, { thread_source: "guardian_review" });
  for (let attempt = 0; attempt < 2; attempt++) {
    await tracker.refresh();
    const view = tracker.getThreadView(thread);
    const bill = view.turnLedger;
    assert.deepEqual(view.subagents, []);
    assert.deepEqual(bill.reviewTotal, [first.current[0]]);
    assert.deepEqual(bill.reviewCurrent, bill.reviewTotal);
    assert.equal(bill.current.length, 2);
    assert.equal(bill.total.reduce((n, row) => n + row.requests, 0), 5);
    assert.equal(bill.childTotal, undefined);
    assert.equal(bill.unassigned, 0);
    assert.equal(tracker.getThreadView(guardian).turnLedger.total[0].requests, 1);
    assert.equal(tracker.getThreadView(other).turnLedger.reviewTotal[0].requests, 1);
    await tracker.stop();
    tracker = createTracker();
  }
} finally {
  await tracker.stop();
  rmSync(sessionRoot, { recursive: true, force: true });
}
console.log("PASS: live turn ledger, mixed models, duplicate responses, legacy snapshots, abort, restart and history cap.");
