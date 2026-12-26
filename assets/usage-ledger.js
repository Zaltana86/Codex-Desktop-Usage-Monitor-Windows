(() => {
  const registry = window.__CODEX_USAGE_MONITOR_MODULES__;
  const { calculate, validate } = registry.pricing;
  const types = { input: "普通输入", cached: "缓存读取", output: "普通输出", reasoning: "推理输出" };
  const labels = { number: "轮次", requests: "请求", turn: "本轮", turnCost: "本轮费用", total: "累计", cost: "累计费用", hit: "缓存命中", speed: "Token 输出速度", ...types };
  const defaultFields = ["number", "turn", "turnCost", "total", "cost"];
  function read() {
    const raw = registry.pricingStore.read();
    const prices = validate(raw?.rules) ?? { rules: [], profiles: [] };
    const fields = raw?.fields ?? defaultFields;
    // Keep the user's field order even when all price rules are temporarily disabled.
    const visible = prices.profiles.length ? fields : fields.filter(id => id !== "turnCost" && id !== "cost");
    return { ...prices, fields, enabled: raw?.enabled !== false, visible: visible.length ? visible : ["number", "turn", "total"] };
  }
  const money = (value, places = 6) => value == null ? "—"
    : value > 0 && value < 10 ** -places ? "<¥" + (10 ** -places).toFixed(places) : "¥" + value.toFixed(places);
  const number = value => value.toLocaleString("en-US");
  const short = new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 3 });
  const speed = rate => Number.isFinite(rate) ? rate.toFixed(1) + " tok/s" : "—";
  function duration(reading, { elapsed = 0, stale = false } = {}) {
    const ms = reading.durationMs;
    if (!Number.isSafeInteger(ms) || ms < 0) return "—";
    const seconds = Math.floor((ms + elapsed) / 1000);
    return Math.floor(seconds / 60) + "分" + String(seconds % 60).padStart(2, "0") + "秒" +
      (reading.incomplete || stale ? "+" : "");
  }
  const hit = bill => !bill.incomplete && (bill.input + bill.cached) ? (100 * bill.cached / (bill.input + bill.cached)).toFixed(1) + "%" : "—";
  const count = (data, id, format = number) => data.incomplete ? "—" : format(data[id]);
  const element = (tag, text, cls) => {
    const node = document.createElement(tag);
    if (text != null) node.append(text);
    if (cls) node.className = cls;
    return node;
  };
  const button = (text, click, cls) => {
    const node = element("button", text, cls);
    node.type = "button";
    node.onclick = click;
    return node;
  };
  const css = `
    .tm {--line:color-mix(in srgb,currentColor 13%,transparent);--sub:color-mix(in srgb,currentColor 66%,transparent);
      --accent:light-dark(#087456,#64dcba);--wash:color-mix(in srgb,var(--accent) 8%,transparent);
      font:normal 13px/1.5 "Segoe UI","Microsoft YaHei",sans-serif;font-variant-numeric:tabular-nums; text-align:left}
    .tm hr{border:0;border-bottom:1px solid var(--line);margin:14px 0}
    :host([data-history-open=true]) .tm{display:none}
    .tm *{box-sizing:border-box}
    .tm button,.tm input,.tm select{font:inherit;color:inherit;line-height:1.55;border:1px solid var(--line);border-radius:7px;background:transparent;padding:5px 9px;min-width:0}
    .tm button{cursor:pointer;white-space:nowrap}
    .tm button:hover,.tm button[aria-pressed=true]{color:var(--accent);background:var(--wash)}
    .tm button:focus-visible,.tm input:focus-visible,.tm select:focus-visible {outline:2px solid var(--accent)}
    .tm button.primary{background:#087456;color:white;padding-inline:16px}
    .tm nav{display:flex;gap:3px;flex-wrap:wrap;border-bottom:1px solid var(--line);padding-bottom:8px}
    .tm nav button{border:0;font-weight:600}
    .tm nav button:last-child{margin-left:auto}
    .tm-main,.tm-original{box-sizing:border-box;height:min(56vh,480px);overflow:auto;overscroll-behavior:contain}
    .tm-main{container-type:inline-size;padding:12px 4px 2px}
    .tm-original{padding-top:12px}
    .tm-main:empty{display:none}
    .tm p{margin:8px 0 0;color:var(--sub);font-size:12px;overflow-wrap:anywhere}
    .tm-reading{display:flex;align-items:baseline;gap:0 12px;flex-wrap:wrap}
    .tm-reading span:first-child{min-width:7em}
    .tm-reading span:nth-child(2){min-width:8em}
    .tm-reading span:last-child{white-space:nowrap}
    .tm .error{color:light-dark(#a93418,#ffad97)}
    .tm-cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
    .tm-card{border:1px solid var(--line);padding:11px 14px;border-radius:10px;overflow-wrap:anywhere}
    .tm-card:first-child{background:var(--wash);border-color:transparent}
    .tm-card strong{display:block;font-size:clamp(16px,2.4vw,23px);font-weight:620;letter-spacing:-.4px;margin:2px 0;color:var(--accent)}
    .tm th:first-child,.tm td:first-child{position:sticky;left:0;background:Canvas}
    .tm-card>span{display:inline-block;max-width:100%;color:var(--sub);font-size:12px}
    .tm-card .tm-time{white-space:nowrap}
    .tm-time::before{content:" · ";white-space:pre}
    .tm table{border-collapse:collapse;min-width:100%;margin:8px 0;font-size:12px;white-space:nowrap}
    .tm td,.tm th{border-bottom:1px solid var(--line);text-align:right;padding:8px 5px}
    .tm td:first-child,.tm th:first-child{text-align:left}
    .tm th{color:var(--sub);font-weight:500}
    .tm .amount{font-weight:600;color:var(--accent)}
    .tm-actions,.tm-fields{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:10px}
    .tm-fields button{font-size:12px}
    .tm-actions strong{margin-right:auto}
    .tm-row{display:grid;grid-template-columns:auto 1.3fr 1.6fr repeat(4,1fr) auto;gap:6px;align-items:end;margin:10px 0}
    .tm-row+.tm-row{border-top:1px solid var(--line);padding-top:10px}
    .tm-row .tm-toggle{grid-column:1/-1;display:flex;align-items:center;gap:4px;cursor:pointer;width:fit-content}
    .tm-row .tm-toggle input[type=checkbox]{margin-block:2px}
    .tm-tier:not([hidden]){display:grid;grid-column:1/-1;grid-template-columns:1.35fr repeat(4,1fr);gap:8px;
      padding:10px;background:var(--wash);border-radius:8px;align-items:end}
    .tm-tier p{grid-column:1/-1;margin:0}
    .tm-tier input{background:Canvas}
    .tm-row input[type=checkbox]{width:16px;height:16px;margin:8px 4px;cursor:pointer}
    .tm-row input{width:100%;display:block;margin-top:4px;color:CanvasText}
    .tm label{font-size:12px;color:var(--sub);min-width:0}
    .tm label input[type=checkbox]{accent-color:var(--accent);vertical-align:middle}
    :host([data-ledger-open=true]) .tm-original,:host([data-history-open=true]) .tm-original{display:none}
    :host(:not([data-history-open=true])) .usage-popover{border-radius:14px;color:CanvasText}
    :host([data-ledger-bar=true]) .usage-summary{color:CanvasText;font-size:clamp(11px,calc(var(--usage-font-size,13px) - 1px),12px)}
    :host([data-ledger-bar=true][data-backend=disconnected]) .usage-summary-items{display:none}
    :host([data-ledger-bar=true]) .usage-summary-items{display:flex;overflow-x:auto;scrollbar-width:none;transform:none;width:auto;gap:0}
    :host([data-ledger-bar=true]) .usage-summary-item{flex:none;padding:0 5px;font-weight:400;font-size:inherit}
    :host([data-ledger-bar=true]) .usage-summary-item::before{display:none}
    :host([data-ledger-bar=true]) .usage-summary-item[data-metric=number]{color:light-dark(#087456,#64dcba);font-weight:600}
    :host([data-ledger-bar=true]) .usage-summary-item[data-metric=total]{border-left:1px solid color-mix(in srgb,currentColor 20%,transparent);padding-left:9px}
    :host([data-ledger-grid=true][data-ledger-wrap=true]) .usage-summary{height:34px;padding:1px 3px}
    :host([data-ledger-grid=true][data-ledger-wrap=true]) .usage-summary-items{display:grid;grid-template-columns:repeat(var(--tm-cols),max-content);grid-template-rows:repeat(2,15px);font-size:11px}
    :host([data-ledger-grid=true][data-ledger-wrap=true]) .usage-summary-item{padding-inline:3px;border:0}
    :host([data-ledger-grid=true][data-compact=true]) .usage-summary-items{font-size:10px}
    :host([data-ledger-grid=true][data-compact=true]) .usage-summary-item[data-metric]{padding-inline:1px}
    :host([data-ledger-standard=true][data-ledger-wrap=true]) .usage-summary-item:first-child{grid-row:span 2}
    @media(max-width:500px){.tm nav button{padding:4px;font-size:12px}}
    @container(max-width:550px){
      .tm-tier:not([hidden]){grid-template-columns:repeat(2,minmax(0,1fr))}
      .tm-tier label:first-child{grid-column:1/-1}
      .tm-row{grid-template-columns:repeat(3,minmax(0,1fr))}.tm-card{padding:7px}.tm nav button{padding:4px 6px}
      .tm-card .tm-time{display:block}.tm-time::before{content:none}
    }
  `;
  function table(parent, header, rows) {
    const grid = element("table");
    for (const [i, values] of [header, ...rows].entries()) {
      const tr = element("tr");
      for (const value of values) tr.append(element(i ? "td" : "th", value, i && String(value).startsWith("¥") ? "amount" : ""));
      grid.append(tr);
    }
    parent.append(grid);
  }

  function settings(parent, config, saved) {
    const base = registry.pricingStore.read();
    const fields = [...config.fields];
    const enabled = element("input");
    enabled.type = "checkbox";
    enabled.checked = config.enabled;
    const label = element("label");
    label.append(enabled, " 在输入框显示轮次和费用（关闭后显示原版指标）");
    const rows = element("div");
    const hint = element("p");
    function updateHint() {
      hint.textContent = !rows.children.length
        ? "尚未添加渠道。点「＋ 添加价格」填写单价，保存后即可查看费用。"
        : rows.querySelector("[name=active]:checked")
          ? "模型 ID 填 * 作为通用价，指定模型优先。每个模型可保存多条价格，仅启用一个渠道。"
          : "没有启用的渠道，保存后将隐藏费用。勾选渠道可恢复费用估算。";
    }
    function add(profile) {
      const row = element("div", null, "tm-row");
      const active = element("input");
      active.name = "active";
      active.type = "checkbox";
      active.checked = profile.active !== false;
      active.onchange = updateHint;
      const label = element("label", "启用");
      label.append(active);
      row.append(label);
      function field(id, title, value) {
        const label = element("label", title);
        const input = element("input");
        input.name = id;
        input.value = value ?? "";
        input.maxLength = id === "model" ? 128 : id === "name" ? 64 : 16;
        if (id === "threshold") input.inputMode = "numeric";
        else if (types[id] || id.startsWith("tier_")) input.inputMode = "decimal";
        label.append(input);
        return label;
      }
      for (const [id, title] of Object.entries({ name: "渠道名称", model: "模型 ID", ...types })) {
        row.append(field(id, title, profile[id]));
      }
      row.append(button("移除", () => { row.remove(); updateHint(); }));
      const toggle = element("label", null, "tm-toggle");
      const tiered = element("input");
      tiered.type = "checkbox";
      tiered.name = "tiered";
      tiered.checked = Boolean(profile.tier);
      toggle.append(tiered, "阶梯计费");
      const tier = element("div", null, "tm-tier");
      tier.hidden = !tiered.checked;
      tiered.onchange = () => { tier.hidden = !tiered.checked; };
      tier.append(field("threshold", "输入阈值（Token）", profile.tier?.threshold ?? 272000));
      for (const [id, title] of Object.entries(types)) {
        tier.append(field("tier_" + id, "二档" + title, profile.tier?.[id]));
      }
      tier.append(element("p", "单次普通输入与缓存读取之和超过阈值时，整笔按二档计费。请按实际分组填写两档单价。"));
      const rounding = element("label", null, "tm-toggle");
      const round = element("input");
      round.type = "checkbox";
      round.name = "roundPerRequest";
      round.checked = Boolean(profile.roundPerRequest);
      rounding.append(round, "逐笔舍入（每次请求的总费用四舍五入到 6 位小数后累加）");
      row.append(toggle, tier, rounding);
      rows.append(row);
    }
    config.rules.forEach(add);
    updateHint();
    const head = element("div", null, "tm-actions");
    head.append(element("strong", "估算单价 · 元 / 百万 Token"), button("＋ 添加价格", () => {
      if (rows.children.length < 20) {
        add({});
        updateHint();
        rows.lastChild.querySelector("[name=name]").focus();
      } else message.textContent = "最多添加 20 条价格。";
    }));
    const choices = element("div", null, "tm-fields");
    function refresh() {
      choices.replaceChildren();
      for (const id of Object.keys(labels)) {
        const index = fields.indexOf(id);
        const toggle = button((index < 0 ? "" : (index + 1) + " · ") + labels[id], () => {
          if (index < 0) fields.push(id);
          else fields.splice(index, 1);
          refresh();
          choices.children[Object.keys(labels).indexOf(id)].focus();
        });
        toggle.setAttribute("aria-pressed", String(index >= 0));
        choices.append(toggle);
      }
    }
    refresh();
    const actions = element("div", null, "tm-actions");
    const message = element("p", registry.pricingStore.error(), "error");
    message.setAttribute("role", "alert");
    const draftRules = () => Array.from(rows.children, row => {
      const read = name => row.querySelector("[name=" + name + "]").value;
      const rule = { active: row.querySelector("[name=active]").checked, name: read("name"), model: read("model") };
      if (row.querySelector("[name=roundPerRequest]").checked) rule.roundPerRequest = true;
      for (const key of Object.keys(types)) rule[key] = read(key);
      if (row.querySelector("[name=tiered]").checked) {
        const limit = read("threshold").trim();
        rule.tier = { threshold: /^\d+$/.test(limit) ? Number(limit) : null };
        for (const key of Object.keys(types)) rule.tier[key] = read("tier_" + key);
      }
      return rule;
    });
    const draft = () => JSON.stringify([draftRules(), fields, enabled.checked]);
    const original = draft();
    const submit = button("保存并重算", async () => {
      if (base !== registry.pricingStore.read()) {
        message.textContent = "其他窗口已更新配置，请取消并重新打开计费设置。";
        return;
      }
      const rules = draftRules();
      if (rules.some(({ tier }) => tier && (!Number.isSafeInteger(tier.threshold) || tier.threshold <= 0))) {
        message.textContent = "输入阈值须为正整数，例如 272000。";
        return;
      }
      const prices = validate(rules);
      if (!prices || !fields.length) {
        message.textContent = !prices ? "请填写渠道和模型，每个模型只启用一个渠道。请填全各档单价，须为非负数，最多 6 位小数。" : "请至少选择一项状态栏指标。";
        return;
      }
      const controls = parent.querySelectorAll("input, button");
      for (const control of controls) control.disabled = true;
      message.textContent = "";
      submit.textContent = "正在保存…";
      try {
        await registry.pricingStore.save({ rules: prices.rules, fields, enabled: enabled.checked });
      } catch (error) {
        message.textContent = error.message || "无法保存计费设置，请稍后重试。";
        return;
      } finally {
        for (const control of controls) control.disabled = false;
        submit.textContent = "保存并重算";
      }
      if (actions.isConnected) saved();
    }, "primary");
    actions.append(submit, button("取消", () => saved()));
    parent.append(head, rows, hint,
      element("hr"), label, element("p", "按点选顺序排列。取消后重新勾选可移到末尾。"), choices, actions, message);
    // Refresh a pristine form on a broadcast, without discarding in-progress edits.
    return () => base !== registry.pricingStore.read() && !submit.disabled && original === draft();
  }
  function viewFor(ledger, config) {
    const bill = rows => {
      const result = calculate(rows, config.profiles);
      if (rows.some(row => row.incomplete)) {
        result.tokens += rows.reduce((sum, row) => sum + (row.unclassified || 0), 0);
        result.incomplete = true;
        result.cost = null;
        for (const id of Object.keys(types)) result.fees[id] = null;
      }
      return result;
    };
    const current = bill(ledger.current), total = bill(ledger.total);
    const turn = ledger.number ? "第 " + ledger.number + " 轮" : "轮次未知";
    const values = {
      number: turn, requests: current.requests + " 次请求",
      turn: "本轮 " + short.format(current.tokens), turnCost: money(current.cost, 4),
      total: "累计 " + short.format(total.tokens), cost: money(total.cost, 4),
      hit: "命中 " + hit(total),
      speed: speed(ledger.averageSpeed),
    };
    for (const id of Object.keys(types)) values[id] = types[id] + " " + count(total, id, short.format);
    return { ledger, current, total, turn, bill, values };
  }

  function detail(panel, view, config, tab) {
    const parent = panel.body;
    if (!view) {
      parent.append(element("p", "等待当前会话的用量记录…"));
      return;
    }
    const { ledger, current, total, turn, bill } = view;
    const priced = config.profiles.length > 0;
    if (tab === 1) {
      parent.append(element("strong", "最近 20 轮 · 含关联子 Agent"));
      table(parent, ["轮次", "耗时", "请求", ...Object.values(types), "总 Token", ...(priced ? ["估算费用"] : [])],
        ledger.history.map(entry => {
          const line = bill(entry.rows);
          const time = element("span", duration(entry));
          if (entry.running) panel.clock = { node: time, entry };
          return [entry.number, time, line.requests, ...Object.keys(types).map(id => count(line, id)), number(line.tokens), ...(priced ? [money(line.cost)] : [])];
        }));
    } else {
      const cards = element("div", null, "tm-cards");
      for (const [title, data] of [[turn + (ledger.running ? " · 进行中" : ""), current], ["会话累计", total]]) {
        const card = element("div", title, "tm-card");
        const tokens = number(data.tokens) + " Token";
        card.append(element("strong", priced ? money(data.cost) : tokens),
          element("span", (priced ? tokens + " · " : "") + data.requests + " 次请求"));
        if (data === total) {
          const time = element("span", "—");
          const label = element("span", "总耗时 ", "tm-time");
          label.append(time);
          card.append(label);
          panel.clock = { node: time };
        }
        if (data.tierRequests != null && !data.incomplete && !data.tierUnavailable) {
          card.append(element("div", "二档 " + number(data.tierRequests) + " 次请求"));
        }
        cards.append(card);
      }
      parent.append(cards);
      const pair = (tokens, cost) => priced ? [tokens, cost] : [tokens];
      const columns = [...pair("本轮 Token", "本轮费用"), ...pair("累计 Token", "累计费用")];
      table(parent, ["分类", ...columns],
        Object.entries(types).map(([id, title]) => [title, ...pair(count(current, id), money(current.fees[id])), ...pair(count(total, id), money(total.fees[id]))]));
      const subtotals = [];
      for (const [label, turnRows, allRows] of [
        ["子任务小计", ledger.childCurrent, ledger.childTotal],
        ["安全审核", ledger.reviewCurrent, ledger.reviewTotal],
      ]) {
        if (!allRows?.length) continue;
        const turn = bill(turnRows || []), all = bill(allRows);
        subtotals.push([label, ...pair(number(turn.tokens), money(turn.cost)), ...pair(number(all.tokens), money(all.cost))]);
      }
      if (subtotals.length) table(parent, ["已含明细", ...columns], subtotals);
      for (const [label, value, aggregate] of [
        ["Token 输出速度", view.values.speed, "会话平均 " + speed(ledger.sessionAverageSpeed)],
        ["缓存命中率", hit(current), "累计 " + hit(total)],
      ]) {
        const row = element("p", null, "tm-reading");
        row.append(element("span", label), element("span", "本轮 " + value), element("span", "·　" + aggregate));
        parent.append(row);
      }
    }
    if (ledger.unassigned) parent.append(element("p", "有 " + number(ledger.unassigned) + " 个 Token 未匹配到有效轮次，仅计入会话累计。"));
    if (total.incomplete) parent.append(element("p", priced
      ? "部分记录缺少分类，保留总量，相关分类与费用暂不显示。"
      : "部分记录缺少分类，保留总量，相关分类暂不显示。", "error"));
    if (!priced) return;
    if (total.roundingUnavailable && !total.incomplete) parent.append(element("p", "缺少逐笔用量，无法按请求舍入。", "error"));
    else if (total.tierUnavailable && !total.incomplete) parent.append(element("p", "缺少逐笔用量，无法估算阶梯费用。", "error"));
    if (total.missing.length) parent.append(element("p", "请在计费设置中补充价格：" + total.missing.join("、"), "error"));
    const rates = new Set(ledger.total.map(row => config.profiles.find(p => p.model === row.model.toLowerCase()) ?? config.profiles.find(p => p.model === "*")));
    const names = [...rates].filter(Boolean).map(p => p.name + (p.model === "*" ? "（通用价）" : ""));
    parent.append(element("p", (names.length ? names.join("、") + " · " : "") + "按当前价格估算，已含子任务和安全审核。"));
    if ([...rates].some(rate => rate?.roundPerRequest)) {
      parent.append(element("p", "已启用逐笔舍入，分类费用按原始精度汇总，合计可能略有差异。"));
    }
  }

  const panels = new WeakMap();
  // Update just the visible clock. The session metric includes turns beyond the 20-row history.
  function updateTime(host, execution, age) {
    const clock = panels.get(host)?.clock;
    if (!clock) return;
    const text = duration(clock.entry || execution, age);
    if (clock.node.textContent !== text) clock.node.textContent = text;
  }
  function mount(host, redraw, initial) {
    const root = element("section", null, "tm");
    const nav = element("nav");
    const body = element("div", null, "tm-main");
    const panel = { tab: initial, body, nav };
    function change(index) {
      panel.tab = index;
      panel.signature = null;
      panel.clock = null;
      body.replaceChildren();
      body.scrollTop = body.scrollLeft = 0;
      redraw();
    }
    ["用量与费用", "轮次明细", "计费设置", "原版面板"].forEach((label, index) => {
      nav.append(button(label, () => { if (index !== panel.tab) change(index); }));
    });
    root.append(element("style", css), nav, body);
    root.addEventListener("keydown", event => {
      if (event.key === "Escape") {
        host.shadowRoot.querySelector(".usage-summary").click();
        host.shadowRoot.querySelector(".usage-summary").focus();
      }
      event.stopPropagation();
    });
    root.addEventListener("change", event => event.stopPropagation());
    const columns = host.shadowRoot.querySelector(".usage-columns");
    const original = element("div", null, "tm-original");
    columns.before(root, original);
    original.append(columns);
    panel.reset = () => change(0);
    panels.set(host, panel);
    return panel;
  }

  // Home has no ledger. Keep zeroes in the bar only, without creating a turn or a speed sample.
  const homeValues = {
    number: "第 0 轮", requests: "0 次请求", turn: "本轮 0K", total: "累计 0K",
    turnCost: money(0, 4), cost: money(0, 4), hit: "命中 0.0%", speed: "0.0 tok/s",
    ...Object.fromEntries(Object.entries(types).map(([id, label]) => [id, label + " 0K"])),
  };
  function render(host, ledger, redraw, home = false) {
    const config = read();
    const view = Array.isArray(ledger?.current) && Array.isArray(ledger?.total) && Array.isArray(ledger?.history)
      ? viewFor(ledger, config) : null;
    const panel = panels.get(host) || mount(host, redraw, config.enabled ? 0 : 3);
    const { nav, body, tab } = panel;
    const fields = config.visible;
    const values = home ? homeValues : view?.values;
    const useBar = Boolean(values && config.enabled);
    host.dataset.ledgerBar = String(useBar);
    host.dataset.ledgerStandard = String(useBar && fields.join() === defaultFields.join());
    const grid = useBar && fields.length > 3;
    host.dataset.ledgerGrid = String(grid);
    if (grid) host.style.setProperty("--tm-cols", String(Math.ceil(fields.length / 2)));
    host.dataset.ledgerOpen = String(tab !== 3);
    for (const [i, node] of [...nav.children].entries()) node.setAttribute("aria-pressed", String(tab === i));
    if (host.dataset.open === "true" && tab !== 3) {
      if (tab === 2) {
        if (!body.children.length || panel.refreshForm?.()) {
          body.replaceChildren();
          panel.refreshForm = settings(body, config, panel.reset);
        }
      } else {
        const signature = JSON.stringify([ledger, config.profiles, tab]);
        if (signature !== panel.signature) {
          panel.signature = signature;
          const scroll = body.scrollTop;
          body.replaceChildren();
          panel.clock = null;
          detail(panel, view, config, tab);
          body.scrollTop = scroll;
        }
      }
    }
    return useBar ? fields.map(id => ({
      source: { id: "ledger", label: "会话估算" },
      metric: { id, label: labels[id], value: values[id], display: values[id],
        ...(id === "speed" && { hint: "本轮主、子 Agent 按有效生成时长加权的平均速度" }) },
    })) : null;
  }

  registry.ledgerPanel = Object.freeze({ render, updateTime });
})();
