import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { JSDOM } from "jsdom";

const { window } = new JSDOM('<div id="monitor"></div>', { url: "https://codex.local/", runScripts: "outside-only" });
try {
  for (const name of ["usage-pricing.cjs", "usage-ledger.js"]) {
    window.eval(await fs.readFile(new URL("../assets/" + name, import.meta.url), "utf8"));
  }
  let stored = null, readError = "", pending;
  window.__CODEX_USAGE_MONITOR_MODULES__.pricingStore = {
    read: () => stored,
    error: () => readError,
    async save(settings) {
      await pending;
      stored = settings;
    },
  };
  const host = window.document.querySelector("#monitor");
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = '<div class="usage-columns"></div>';
  host.dataset.open = "true";
  const rows = [{ model: "test", input: 1000000, cached: 0, output: 100, reasoning: 0, requests: 2 }];
  let data = { current: rows, total: rows, history: [
    { number: 7, rows, durationMs: 125999, running: true },
    { number: 6, rows, durationMs: 0 }, { number: 5, rows }, { number: 4, rows, durationMs: 3605000, incomplete: true },
  ], number: 7, running: true };
  const render = () => window.__CODEX_USAGE_MONITOR_MODULES__.ledgerPanel.render(host, data, render);
  const el = selector => shadow.querySelector(selector);
  const click = text => [...shadow.querySelectorAll("button")].find(node => node.textContent === text).click();
  const settle = () => new Promise(resolve => setImmediate(resolve));
  const save = async () => { click("保存并重算"); await settle(); };
  const fields = () => Array.from(render(), item => item.metric.id);
  const tokensOnly = () => {
    assert.deepEqual(fields(), ["number", "turn", "total"]);
    assert.doesNotMatch(el(".tm-main").textContent, /费用|¥|补充价格|通用价/);
  };
  assert.equal(render()[0].metric.display, "第 7 轮");
  tokensOnly();
  assert.match(el(".tm-main").textContent, /Token 输出速度\s*本轮 —\s*·\s*会话平均 —/);
  assert.match(el(".tm-card").textContent, /1,000,100 Token.*2 次请求/);
  assert.doesNotMatch(el(".tm-card").textContent, /总耗时/);
  assert.match(el(".tm-card:last-child").textContent, /2 次请求.*总耗时 —/);
  click("轮次明细");
  assert.deepEqual([...shadow.querySelectorAll("th")].slice(0, 3).map(cell => cell.textContent), ["轮次", "耗时", "请求"]);
  assert.deepEqual([...shadow.querySelectorAll("td:nth-child(2)")].map(cell => cell.textContent),
    ["2分05秒", "0分00秒", "—", "60分05秒+"]);
  assert.equal(el("td").textContent, "7");
  tokensOnly();
  readError = "无法读取计费设置";
  click("计费设置");
  assert.match(el(".tm-main").textContent, /无法读取计费设置/);
  click("取消");
  readError = "";
  click("计费设置");
  assert.equal(el(".tm-row"), null);
  assert.match(el(".tm-main").textContent, /尚未添加/);
  click("＋ 添加价格");
  for (const [field, value] of Object.entries({ name: "测试渠道", model: "*", cached: "1", output: "3", reasoning: "5" })) {
    el("[name=" + field + "]").value = value;
  }
  el("[name=input]").value = "-1";
  click("保存并重算");
  assert.ok(el(".error").textContent);
  el("[name=input]").value = "1.25";
  render();
  assert.equal(el("[name=input]").value, "1.25");
  let reject;
  pending = new Promise((_, fail) => { reject = fail; });
  click("保存并重算");
  assert.equal(el(".primary").disabled, true);
  assert.equal(stored, null);
  assert.deepEqual(fields(), ["number", "turn", "total"]);
  reject(new Error("保存失败，请检查目录权限。"));
  await settle();
  assert.equal(el(".error").textContent, "保存失败，请检查目录权限。");
  assert.equal(el("[name=input]").value, "1.25");
  pending = null;
  await save();
  assert.deepEqual(fields(), ["number", "turn", "turnCost", "total", "cost"]);
  assert.equal(render()[2].metric.display, "¥1.2503");
  assert.match(el(".tm-main").textContent, /¥1.250300/);
  click("计费设置");
  el("[name=tiered]").click();
  assert.equal(el(".tm-tier").hidden, false);
  assert.equal(el("[name=threshold]").value, "272000");
  el("[name=threshold]").value = "1e2";
  await save();
  assert.match(el(".error").textContent, /阈值/);
  el("[name=threshold]").value = "500000";
  await save();
  assert.match(el(".error").textContent, /各档单价/);
  for (const [key, value] of Object.entries({ input: "2", cached: "0", output: "6", reasoning: "7" })) {
    el("[name=tier_" + key + "]").value = value;
  }
  rows[0].samples = [[400000, 0, 40, 0], [600000, 0, 60, 0]];
  await save();
  assert.equal(render()[2].metric.display, "¥1.7005");
  assert.match(el(".tm-card").textContent, /二档 1 次请求/);
  click("轮次明细");
  assert.match(el(".tm-main").textContent, /¥1.700480/);
  click("计费设置");
  assert.equal(el("[name=tiered]").checked, true);
  assert.equal(el("[name=tier_reasoning]").value, "7");
  el("[name=threshold]").value = "600000";
  await save();
  assert.equal(render()[2].metric.display, "¥1.2503");
  assert.match(el(".tm-card").textContent, /二档 0 次请求/);
  click("计费设置");
  el("[name=tiered]").click();
  await save();
  assert.equal(stored.rules[0].tier, undefined);
  assert.doesNotMatch(el(".tm-card").textContent, /二档/);
  click("计费设置");
  const previous = stored;
  stored = { ...stored, rules: [{ ...stored.rules[0], input: "9" }] };
  render();
  assert.equal(el("[name=input]").value, "9", "pristine form follows the other window");
  el("[name=input]").value = "8";
  stored = previous;
  render();
  assert.equal(el("[name=input]").value, "8", "unsaved draft survives a broadcast");
  await save();
  assert.match(el(".error").textContent, /其他窗口/);
  assert.equal(stored, previous);
  click("取消");
  click("轮次明细");
  assert.match(el(".tm-main").textContent, /估算费用.*¥1.250300/);
  click("计费设置");
  click("＋ 添加价格");
  const rule = shadow.querySelectorAll(".tm-row")[1];
  for (const [field, value] of Object.entries({ model: "*", name: "第二渠道", input: "2", output: "0", reasoning: "0", cached: "0" })) {
    rule.querySelector("[name=" + field + "]").value = value;
  }
  click("保存并重算");
  assert.match(el(".error").textContent, /只启用一个渠道/);
  el("[name=active]").click();
  await save();
  assert.equal(render()[2].metric.display, "¥2.0000");
  click("计费设置");
  assert.equal(el("[name=active]").checked, false);
  assert.equal(shadow.querySelectorAll(".tm-row").length, 2);
  click("取消");
  click("计费设置");
  el("[name=model]").value = "child";
  el("[name=active]").click();
  await save();
  const child = [{ model: "child", input: 1000000, cached: 0, output: 0, reasoning: 0, requests: 1 }];
  const combined = [...rows, ...child];
  data = { ...data, current: combined, total: combined, childCurrent: child, childTotal: child,
    averageSpeed: 12.5, sessionAverageSpeed: 62.54 };
  assert.equal(render()[2].metric.display, "¥3.2500");
  assert.match(el(".tm-main").textContent, /本轮 12\.5 tok\/s\s*·\s*会话平均 62\.5 tok\/s/);
  assert.match(el(".tm-main").textContent, /子任务小计.*¥1.250000.*12\.5 tok\/s/);
  const review = [{ ...child[0], input: 100 }];
  const original = data;
  data = { ...data, reviewCurrent: [], reviewTotal: review, total: [...combined, ...review] };
  render();
  assert.match(el(".tm-main").textContent, /安全审核0¥0\.000000100¥0\.000125/);
  assert.match(el(".tm-card:last-child").textContent, /¥3\.250125/);
  click("计费设置");
  el("[name=roundPerRequest]").click();
  await save();
  assert.equal(stored.rules[0].roundPerRequest, true);
  assert.match(el(".tm-main").textContent, /已启用逐笔舍入/);
  click("计费设置");
  assert.equal(el("[name=roundPerRequest]").checked, true);
  el("[name=roundPerRequest]").click();
  await save();
  data = original;
  render();
  assert.doesNotMatch(el(".tm-main").textContent, /安全审核0/);
  click("计费设置");
  for (const active of shadow.querySelectorAll("[name=active]")) active.click();
  await save();
  tokensOnly();
  assert.match(el(".tm-main").textContent, /子任务小计.*1,000,000.*12\.5 tok\/s/);
  click("计费设置");
  assert.equal(shadow.querySelectorAll(".tm-row").length, 2);
  el("[name=active]").click();
  await save();
  assert.match(el(".tm-main").textContent, /补充价格.*test/);
  click("计费设置");
  el("[name=active]:not(:checked)").click();
  await save();
  assert.equal(render()[2].metric.display, "¥3.2500");
  rows[0].incomplete = true;
  assert.equal(render()[2].metric.display, "—");
  assert.match(el(".tm-main").textContent, /本轮 —/);
  assert.equal(el("td:nth-child(2)").textContent, "—");
  click("计费设置");
  click("移除");
  click("移除");
  assert.match(el(".tm-main").textContent, /尚未添加/);
  // Keep the user's cost-only selection while falling back to token totals.
  click("1 · 轮次");
  click("1 · 本轮");
  click("2 · 累计");
  await save();
  assert.equal(stored.rules.length, 0);
  assert.deepEqual([...stored.fields], ["turnCost", "cost"]);
  tokensOnly();
  click("计费设置");
  click("Token 输出速度");
  await save();
  assert.deepEqual(fields(), ["speed"]);
  assert.equal(render()[0].metric.display, "12.5 tok/s");
  data = { ...data, averageSpeed: undefined };
  assert.equal(render()[0].metric.display, "—");
  assert.match(el(".tm-main").textContent, /本轮 —\s*·\s*会话平均 62\.5 tok\/s/);
  data = null;
  assert.equal(render(), null);
  assert.equal(el(".tm-main").textContent, "等待当前会话的用量记录…");
  const home = () => window.__CODEX_USAGE_MONITOR_MODULES__.ledgerPanel.render(host, null, render, true);
  const homeFields = () => Array.from(home(), item => item.metric.display);
  stored = null;
  assert.deepEqual(homeFields(), ["第 0 轮", "本轮 0K", "累计 0K"]);
  stored = { fields: ["requests", "speed", "hit", "input", "cost"], rules: [] };
  assert.deepEqual(homeFields(), ["0 次请求", "0.0 tok/s", "命中 0.0%", "普通输入 0K"]);
  stored.enabled = false;
  assert.equal(home(), null, "original bar stays selected on Home");
  assert.equal(render(), null);
  click("原版面板");
  assert.equal(host.dataset.ledgerOpen, "false");
  console.log("PASS: ledger navigation, empty channels, save errors, repricing and session reset");
} finally {
  window.close();
}
