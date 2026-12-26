import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import test from "node:test";

const window = {};
vm.runInNewContext(await readFile(new URL("../assets/usage-pricing.cjs", import.meta.url), "utf8"), { window });
const { normalize, calculate } = window.__CODEX_USAGE_MONITOR_MODULES__.pricing;
const rate = { name: "Sample", model: "test", input: "1.20", cached: "0.125", output: "3", reasoning: "3" };
const usage = { model: "TEST", input: 100, cached: 25, output: 50, reasoning: 10, requests: 2 };

test("nested counters are disjoint, with no double billing", () => {
  const bill = calculate([usage], [{ ...rate, reasoning: "4" }]);
  assert.deepEqual(structuredClone(bill), {
    tokens: 150, input: 75, cached: 25, output: 40, reasoning: 10, requests: 2,
    fees: { input: 0.00009, cached: 0.000003125, output: 0.00012, reasoning: 0.00004 },
    missing: [], cost: 0.000253125,
  });
});

test("model override wins over wildcard and tiny charges survive aggregation", () => {
  const cheap = { name: "Default", model: "*", input: "0.000001", output: "0", cached: "0", reasoning: "0" };
  const rows = Array.from({ length: 10 }, () => ({ ...usage, model: "second", input: 1, cached: 0 }));
  const bill = calculate([...rows, usage], [cheap, rate]);
  assert.equal(bill.cost, 0.00024312501);
  assert.equal(bill.requests, 22);
  assert.equal(calculate([usage], [{ ...cheap, input: "0" }]).cost, 0);
});

test("no active rates preserve usage and leave all fees unset", () => {
  const bill = calculate([usage], []);
  assert.deepEqual(structuredClone(bill), {
    tokens: 150, input: 75, cached: 25, output: 40, reasoning: 10, requests: 2,
    fees: { input: null, cached: null, output: null, reasoning: null },
    missing: ["test"], cost: null,
  });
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
  assert.equal(normalize([{ ...rate, input: " .75 ", model: " TEST " }])[0].input, "0.75");
  for (const value of ["", " ", null, 2, "-1", "1.0000001", "1e2", "NaN", "1,25", "1.2.3"]) {
    assert.equal(normalize([{ ...rate, input: value }]), null);
  }
  assert.equal(normalize([{ ...rate, name: " " }]), null);
  assert.equal(normalize([{ ...rate, model: "" }]), null);
  assert.equal(normalize([rate, { ...rate, model: " TEST " }]), null);
  assert.equal(normalize(Array.from({ length: 21 }, (_, i) => ({ ...rate, model: String(i) }))), null);
  assert.equal(normalize([]).length, 0);
});

const tier = { threshold: 272000, input: "1.04", cached: "0.052", output: "3.9", reasoning: "3.9" };
const astra = { name: "Example", model: "*", input: "0.52", cached: "0.026", output: "2.6", reasoning: "2.6", tier };

test("round each combined request once, retaining exact categories and model-specific tiers", () => {
  const rounded = { ...astra, roundPerRequest: true };
  const pair = { model: "test", input: 2, cached: 0, output: 0, reasoning: 0, requests: 2,
    samples: [[1, 0, 0, 0], [1, 0, 0, 0]] };
  assert.equal(calculate([pair], [rounded]).cost, 0.000002);
  assert.equal(calculate([pair], [rounded]).fees.input, 0.00000104);
  assert.equal(calculate([pair], [astra]).cost, 0.00000104);
  assert.equal(calculate([pair], [rounded, { ...astra, model: "test" }]).cost, 0.00000104);
  assert.equal(normalize([{ ...rounded, roundPerRequest: "true" }]), null);
  const single = { ...pair, requests: 1, input: 1, output: 1, samples: undefined };
  assert.equal(calculate([single], [rounded]).cost, 0.000003);
  assert.equal(calculate([{ ...single, output: 0 }], [{ ...rounded, input: "0.5" }]).cost, 0.000001);
  const mixed = { ...pair, input: 544001, cached: 520000, output: 2000, reasoning: 600,
    samples: [[272000, 260000, 1000, 300], [272001, 260000, 1000, 300]] };
  assert.equal(calculate([mixed], [rounded]).cost, 0.045501);
  assert.equal(calculate([{ ...pair, samples: undefined }], [{ ...rounded, tier: undefined }]).cost, null);
});

test("tier applies to the whole request above the inclusive input limit, including cache", () => {
  const edge = { ...usage, requests: 1, input: 272000, cached: 260000, output: 1000, reasoning: 300 };
  const above = { ...edge, input: 272001 };
  const mixed = { ...edge, input: 544001, cached: 520000, output: 2000, reasoning: 600, requests: 2,
    samples: [[272000, 260000, 1000, 300], [272001, 260000, 1000, 300]] };
  assert.equal(calculate([edge], [astra]).cost, 0.0156);
  assert.equal(calculate([above], [astra]).cost, 0.02990104);
  const bill = calculate([mixed], [astra]);
  assert.equal(bill.cost, 0.04550104);
  assert.equal(bill.tierRequests, 1);
  assert.equal(bill.requests, 2);
  assert.equal(bill.tokens, 546001);
  assert.equal(calculate([mixed], [{ ...astra, tier: { ...tier, threshold: 272001 } }]).cost, 0.03120052);
  assert.equal(calculate([mixed], [astra, rate]).cost, calculate([mixed], [rate]).cost);
  assert.equal(calculate([{ ...mixed, samples: undefined }], [astra]).cost, null);
  assert.equal(calculate([above], [{ ...astra, tier: { ...tier, reasoning: "0" } }]).fees.reasoning, 0);
});

test("incomplete or invalid tiers cannot revert silently to flat prices", () => {
  for (const threshold of [0, -1, 0.5, "1e2", NaN, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(normalize([{ ...astra, tier: { ...tier, threshold } }]), null);
  }
  for (const input of ["", "-1", "1.1234567", undefined]) {
    assert.equal(normalize([{ ...astra, tier: { ...tier, input } }]), null);
  }
});
