import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

const window = {};
vm.runInNewContext(await readFile(new URL("../assets/usage-pricing.js", import.meta.url), "utf8"), { window });
const { normalize, calculate } = window.__CODEX_USAGE_MONITOR_MODULES__.pricing;
const rate = { name: "Sample", model: "test", input: "0.52", cached: "0.026", output: "2.6", reasoning: "2.6" };
const usage = { model: "TEST", input: 100, cached: 25, output: 50, reasoning: 10, requests: 2 };

test("nested counters are disjoint, with no double billing", () => {
  const bill = calculate([usage], [{ ...rate, reasoning: "3.5" }]);
  assert.deepEqual(structuredClone(bill), {
    tokens: 150, input: 75, cached: 25, output: 40, reasoning: 10, requests: 2,
    fees: { input: 0.000039, cached: 0.00000065, output: 0.000104, reasoning: 0.000035 },
    missing: [], cost: 0.00017865,
  });
});

test("model override wins over wildcard and tiny charges survive aggregation", () => {
  const cheap = { name: "Default", model: "*", input: "0.000001", output: "0", cached: "0", reasoning: "0" };
  const rows = Array.from({ length: 10 }, () => ({ ...usage, model: "second", input: 1, cached: 0 }));
  const bill = calculate([...rows, usage], [cheap, rate]);
  assert.equal(bill.cost, 0.00016965001);
  assert.equal(bill.requests, 22);
  assert.equal(calculate([usage], [{ ...cheap, input: "0" }]).cost, 0);
});

test("missing rates retain tokens and suppress partial charges", () => {
  const bill = calculate([usage, { ...usage, model: "OTHER" }], [rate]);
  assert.equal(bill.tokens, 300);
  assert.equal(bill.cost, null);
  assert.equal(bill.fees.input, null);
  assert.deepEqual([...bill.missing], ["other"]);
  assert.equal(calculate([{ ...usage, cached: 101 }], [rate]).cost, null);
  assert.equal(calculate([{ ...usage, reasoning: 51 }], [rate]).cost, null);
});

test("settings reject ambiguous or invalid rates and duplicate model overrides", () => {
  assert.equal(normalize([{ ...rate, input: " .52 ", model: " TEST " }])[0].input, "0.52");
  for (const value of ["", " ", null, 2, "-1", "1.0000001", "1e2", "NaN", "1,25", "1.2.3"]) {
    assert.equal(normalize([{ ...rate, input: value }]), null);
  }
  assert.equal(normalize([{ ...rate, name: " " }]), null);
  assert.equal(normalize([{ ...rate, model: "" }]), null);
  assert.equal(normalize([rate, { ...rate, model: " TEST " }]), null);
  assert.equal(normalize(Array.from({ length: 21 }, (_, i) => ({ ...rate, model: String(i) }))), null);
  assert.equal(normalize([]).length, 0);
});
