import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { createPricingStore } from "../scripts/pricing-settings.mjs";

const source = await fs.readFile(new URL("../assets/usage-pricing.cjs", import.meta.url), "utf8");
const key = "codex-token-monitor/prices-v1";
const rate = { name: "Synthetic", model: "*", active: true, input: "1", cached: "0", output: "3", reasoning: "4" };
const config = { enabled: true, fields: ["turn", "cost", "speed"], rules: [rate] };

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "codex-price-"));
  const file = path.join(root, "pricing.json");
  const sessions = [];
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  const open = () => createPricingStore(path.join(root, "ui-settings.json"), () => sessions);
  async function connect(store, legacy) {
    const { window } = new JSDOM("", { url: "https://example.invalid", runScripts: "outside-only" });
    t.after(() => window.close());
    if (legacy) window.localStorage.setItem(key, JSON.stringify(legacy));
    const session = new EventEmitter();
    session.evaluate = async expression => window.eval(expression);
    session.send = async (method, { name }) => {
      assert.equal(method, "Runtime.addBinding");
      window[name] = payload => session.emit("Runtime.bindingCalled", { name, payload });
    };
    sessions.push(session);
    await store.attach(session);
    await session.evaluate(await store.seed(session) + source);
    const ui = window.__CODEX_USAGE_MONITOR_MODULES__.pricingStore;
    window.__CODEX_USAGE_MONITOR_STATE__ = { applyPricing: ui.apply };
    return { ui, read: () => structuredClone(ui.read()), legacy: () => window.localStorage.getItem(key) };
  }
  return { file, open, connect, disk: async () => JSON.parse(await fs.readFile(file, "utf8")) };
}

test("fresh installs have no prices, disk commits update all windows, empty stays empty", async t => {
  const { open, connect, disk, file } = await fixture(t);
  const store = await open();
  const a = await connect(store), b = await connect(store);
  assert.equal(a.read(), null);
  await assert.rejects(fs.stat(file), { code: "ENOENT" });
  await a.ui.save({ ...config, extra: true, rules: [{ ...rate, extra: "drop" }] });
  await store.flush();
  assert.deepEqual(await disk(), config);
  assert.deepEqual(b.read(), config);
  await assert.rejects(a.ui.save({ ...config, rules: [rate, rate] }), /无法保存/);
  assert.deepEqual(await disk(), config);
  const empty = { ...config, rules: [] };
  await b.ui.save(empty);
  assert.deepEqual((await connect(await open(), config)).read(), empty);
});

test("two simultaneous edits cannot silently replace each other's prices", async t => {
  const { open, connect, disk } = await fixture(t);
  const store = await open();
  const a = await connect(store), b = await connect(store);
  const first = a.ui.save(config);
  const stale = b.ui.save({ ...config, rules: [] });
  await Promise.all([first, assert.rejects(stale, /其他窗口/)]);
  assert.deepEqual(await disk(), config);
  assert.deepEqual(b.read(), config);
});

test("old preferences take precedence over a local fallback, and are removed only after saving", async t => {
  const { open, connect, file, disk } = await fixture(t);
  await fs.writeFile(file, JSON.stringify({ ...config, rules: [], preferLegacy: true }));
  const legacy = { ...config, profiles: [rate], rules: undefined };
  const migrated = await connect(await open(), legacy);
  assert.equal(migrated.legacy(), null);
  assert.deepEqual(migrated.read(), config);
  assert.deepEqual(await disk(), config);
  assert.deepEqual((await connect(await open(), { ...config, rules: [] })).read(), config);
});

test("migrate saved rules without a file, keep disabled rates and field order", async t => {
  const { open, connect, disk } = await fixture(t);
  const previous = { ...config, enabled: false, rules: [{ ...rate, active: false }, rate] };
  const migrated = await connect(await open(), previous);
  assert.equal(migrated.legacy(), null);
  assert.deepEqual(await disk(), previous);
});

test("failed migration keeps local data and failed saves never change active prices", async t => {
  const { open, connect, file } = await fixture(t);
  const store = await open();
  await fs.mkdir(file);
  const a = await connect(store, config);
  assert.match(a.ui.error(), /未能迁移/);
  assert.deepEqual(JSON.parse(a.legacy()), config);
  await assert.rejects(a.ui.save(config), /无法保存/);
  assert.equal(a.read(), null);
  await fs.rmdir(file);
  await a.ui.save(config);
  assert.deepEqual(a.read(), config);
});

test("an unreadable configuration is never replaced with defaults", async t => {
  const { open, connect, file } = await fixture(t);
  await fs.writeFile(file, "{broken");
  const a = await connect(await open(), config);
  assert.match(a.ui.error(), /无法读取/);
  await assert.rejects(a.ui.save(config), /无法读取/);
  assert.equal(await fs.readFile(file, "utf8"), "{broken");
});

test("a new panel never sends tiered settings to a fixed-price backend", async t => {
  const { window } = new JSDOM("", { runScripts: "outside-only" });
  t.after(() => window.close());
  window.__CODEX_MONITOR_PRICING__ = { value: config, error: "" };
  let writes = 0;
  window.__codexUsageMonitorSavePricing = () => { writes++; throw new Error("legacy write"); };
  window.eval(source);
  const ui = window.__CODEX_USAGE_MONITOR_MODULES__.pricingStore;
  const tier = { threshold: 272000, input: "2", cached: "0", output: "5", reasoning: "5" };
  await assert.rejects(ui.save({ ...config, rules: [{ ...rate, tier }] }), /后台.*阶梯/);
  await assert.rejects(ui.save({ ...config, rules: [{ ...rate, roundPerRequest: true }] }), /后台.*逐笔舍入/);
  assert.equal(writes, 0);
  assert.deepEqual(ui.read(), config);
});

test("optional tier persists across restarts and invalid edits preserve the previous rates", async t => {
  const { open, connect, disk } = await fixture(t);
  const a = await connect(await open());
  const tier = { threshold: 272000, input: "2", cached: "0.125", output: "5", reasoning: "6" };
  const saved = { ...config, rules: [{ ...rate, tier, roundPerRequest: true }] };
  await a.ui.save(saved);
  assert.deepEqual((await connect(await open())).read(), saved);
  await assert.rejects(a.ui.save({ ...config, rules: [{ ...rate, tier: { ...tier, threshold: 0 } }] }), /无法保存/);
  assert.deepEqual(await disk(), saved);
});
