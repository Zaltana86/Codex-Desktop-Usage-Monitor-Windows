import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { JSDOM } from "jsdom";

const { window } = new JSDOM('<div id="monitor"></div>', { url: "https://codex.local/", runScripts: "outside-only" });
try {
  for (const name of ["usage-pricing", "usage-ledger"]) {
    window.eval(await fs.readFile(new URL("../assets/" + name + ".js", import.meta.url), "utf8"));
  }
  const host = window.document.querySelector("#monitor");
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = '<div class="usage-columns"></div>';
  host.dataset.open = "true";
  const rows = [{ model: "test", input: 1000000, cached: 0, output: 100, reasoning: 0, requests: 2 }];
  let data = { current: rows, total: rows, history: [{ number: 7, rows }], number: 7, running: true };
  const render = () => window.__CODEX_USAGE_MONITOR_MODULES__.ledgerPanel.render(host, data, render);
  const el = selector => shadow.querySelector(selector);
  const click = text => [...shadow.querySelectorAll("button")].find(node => node.textContent === text).click();
  assert.equal(render()[0].metric.display, "第 7 轮");
  assert.match(el(".tm-main").textContent, /¥0.520260/);
  click("轮次明细");
  assert.equal(el("td").textContent, "7");
  click("计费设置");
  el("[name=input]").value = "-1";
  click("保存并重算");
  assert.ok(el(".error").textContent);
  el("[name=input]").value = "1.25";
  render();
  assert.equal(el("[name=input]").value, "1.25");
  click("保存并重算");
  assert.equal(render()[2].metric.display, "¥1.2503");
  assert.match(el(".tm-main").textContent, /¥1.250260/);
  click("计费设置");
  click("＋ 添加价格");
  const rule = shadow.querySelectorAll(".tm-row")[1];
  for (const [field, value] of Object.entries({ model: "*", name: "第二渠道", input: "2", output: "0", reasoning: "0", cached: "0" })) {
    rule.querySelector("[name=" + field + "]").value = value;
  }
  click("保存并重算");
  assert.match(el(".error").textContent, /只启用一个渠道/);
  el("[name=active]").click();
  click("保存并重算");
  assert.equal(render()[2].metric.display, "¥2.0000");
  click("计费设置");
  assert.equal(el("[name=active]").checked, false);
  assert.equal(shadow.querySelectorAll(".tm-row").length, 2);
  click("取消");
  click("计费设置");
  el("[name=model]").value = "child";
  el("[name=active]").click();
  click("保存并重算");
  const child = [{ model: "child", input: 1000000, cached: 0, output: 0, reasoning: 0, requests: 1 }];
  const combined = [...rows, ...child];
  data = { ...data, current: combined, total: combined, childCurrent: child, childTotal: child, averageSpeed: 12.5 };
  assert.equal(render()[2].metric.display, "¥3.2500");
  assert.match(el(".tm-main").textContent, /子任务小计.*¥1.250000.*12\.5 tok\/s/);
  rows[0].incomplete = true;
  assert.equal(render()[2].metric.display, "—");
  assert.match(el(".tm-main").textContent, /本轮 —/);
  assert.equal(el("td:nth-child(2)").textContent, "—");
  data = null;
  assert.equal(render(), null);
  assert.doesNotMatch(el(".tm-main").textContent, /2.000000/);
  click("原版面板");
  assert.equal(host.dataset.ledgerOpen, "false");
  console.log("PASS: ledger navigation, validation, draft, repricing and session reset");
} finally {
  window.close();
}
