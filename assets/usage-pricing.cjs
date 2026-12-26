(() => {
  const buckets = ["input", "cached", "output", "reasoning"];
  const clean = value => typeof value === "string" ? value.trim() : "";

  function prices(source) {
    const rates = {};
    for (const bucket of buckets) {
      const rate = clean(source?.[bucket]);
      if (!/^(?:\d{1,9}(?:\.\d{1,6})?|\.\d{1,6})$/.test(rate)) return null;
      rates[bucket] = rate.startsWith(".") ? "0" + rate : rate;
    }
    return rates;
  }

  // One model-specific price per model, with an optional "*" fallback.
  function normalize(profiles) {
    if (!Array.isArray(profiles) || profiles.length > 20) return null;
    const seen = new Set();
    const result = [];
    for (const profile of profiles) {
      const name = clean(profile?.name);
      const model = clean(profile?.model).toLowerCase();
      if (!name || name.length > 64 || !model || model.length > 128 || seen.has(model)) return null;
      seen.add(model);
      const base = prices(profile);
      if (!base) return null;
      const normalized = { name, model, ...base };
      if (profile.roundPerRequest !== undefined && typeof profile.roundPerRequest !== "boolean") return null;
      if (profile.roundPerRequest) normalized.roundPerRequest = true;
      if (profile.tier !== undefined) {
        const threshold = profile.tier?.threshold;
        const upper = prices(profile.tier);
        if (!Number.isSafeInteger(threshold) || threshold <= 0 || !upper) return null;
        normalized.tier = { threshold, ...upper };
      }
      result.push(normalized);
    }
    return result;
  }

  // Disabled channels remain editable, but enabled channels must have unique models.
  function validate(rules) {
    if (!Array.isArray(rules) || rules.length > 20) return null;
    const clean = [];
    for (const rule of rules) {
      const row = normalize([rule])?.[0];
      if (!row || (rule.active !== undefined && typeof rule.active !== "boolean")) return null;
      clean.push({ ...row, active: rule.active !== false });
    }
    const profiles = normalize(clean.filter(row => row.active));
    return profiles ? { rules: clean, profiles } : null;
  }

  // Use the same rate checks in the renderer and in the Node file writer.
  if (typeof window === "undefined") {
    module.exports = { validate };
    return;
  }
  const registry = window.__CODEX_USAGE_MONITOR_MODULES__ ||= {};

  // Rates are CNY per million tokens, with up to six decimal places.
  // Accumulate in 10^-12 yuan and only convert for display after aggregation.
  function scaledRate(rate) {
    const [whole, fraction = ""] = rate.split(".");
    return BigInt(whole + fraction.padEnd(6, "0"));
  }
  const yuan = amount => Number(String(amount) + "e-12");

  // Crow AI rounds the combined cost of each request to a millionth of a
  // yuan. Keep the four category amounts exact and adjust only the total.
  function roundingAdjustment(row, rate) {
    const scale = prices => buckets.map(key => scaledRate(prices[key]));
    const base = scale(rate), upper = rate.tier && scale(rate.tier);
    const samples = row.requests === 1
      ? [[row.input, row.cached, row.output, row.reasoning]] : row.samples;
    let adjustment = 0n;
    for (const [input, cached, output, reasoning] of samples) {
      const prices = upper && input > rate.tier.threshold ? upper : base;
      const cost = BigInt(input - cached) * prices[0] + BigInt(cached) * prices[1]
        + BigInt(output - reasoning) * prices[2] + BigInt(reasoning) * prices[3];
      const remainder = cost % 1000000n;
      adjustment += remainder >= 500000n ? 1000000n - remainder : -remainder;
    }
    return adjustment;
  }

  // Select a price for the entire request using inclusive input (cache already
  // included). Sum counts before multiplying to keep BigInt work per model.
  function upperUsage(row, threshold) {
    if (row.requests === 1) return row.input > threshold ? row : null;
    const high = { input: 0, cached: 0, output: 0, reasoning: 0, requests: 0 };
    for (const [input, cached, output, reasoning] of row.samples) {
      if (input <= threshold) continue;
      high.input += input;
      high.cached += cached;
      high.output += output;
      high.reasoning += reasoning;
      high.requests++;
    }
    return high.requests ? high : null;
  }

  function netUsage(row) {
    return {
      input: row.input - row.cached, cached: row.cached,
      output: row.output - row.reasoning, reasoning: row.reasoning,
    };
  }

  function calculate(rows, profiles) {
    const rates = new Map((normalize(profiles) ?? []).map(profile => [profile.model, profile]));
    const missing = new Set();
    const totals = { tokens: 0, input: 0, cached: 0, output: 0, reasoning: 0, requests: 0 };
    const amounts = { input: 0n, cached: 0n, output: 0n, reasoning: 0n };
    let adjustment = 0n;

    for (const row of Array.isArray(rows) ? rows : []) {
      const model = clean(row?.model).toLowerCase() || "unknown";
      const rate = rates.get(model) ?? rates.get("*");
      if (!row || !buckets.every(key => Number.isSafeInteger(row[key]) && row[key] >= 0)
          || row.cached > row.input || row.reasoning > row.output) {
        missing.add(model);
        continue;
      }
      const net = netUsage(row);
      totals.requests += Number.isSafeInteger(row.requests) && row.requests > 0 ? row.requests : 0;
      totals.tokens += row.input + row.output;
      for (const key of buckets) totals[key] += net[key];
      if (!rate) {
        missing.add(model);
        continue;
      }
      if ((rate.tier || rate.roundPerRequest) && row.requests !== 1
          && (!Array.isArray(row.samples) || row.samples.length !== row.requests)) {
        if (rate.tier) totals.tierUnavailable = true;
        if (rate.roundPerRequest) totals.roundingUnavailable = true;
        continue;
      }
      if (rate.roundPerRequest) adjustment += roundingAdjustment(row, rate);
      let upper;
      if (rate.tier) {
        const high = upperUsage(row, rate.tier.threshold);
        totals.tierRequests = (totals.tierRequests ?? 0) + (high?.requests ?? 0);
        if (high) upper = netUsage(high);
      }
      for (const key of buckets) {
        const extra = upper?.[key] ?? 0;
        amounts[key] += BigInt(net[key] - extra) * scaledRate(rate[key]);
        if (extra) amounts[key] += BigInt(extra) * scaledRate(rate.tier[key]);
      }
    }

    // Never present a partially priced conversation as a complete estimate.
    const priced = missing.size === 0 && !totals.tierUnavailable && !totals.roundingUnavailable;
    const fees = {};
    let sum = adjustment;
    for (const key of buckets) {
      fees[key] = priced ? yuan(amounts[key]) : null;
      sum += amounts[key];
    }
    return { ...totals, cost: priced ? yuan(sum) : null, missing: [...missing], fees };
  }

  registry.pricing = Object.freeze({ normalize, validate, calculate });

  let { value = null, error = "", supportsTiers = false, supportsRounding = false } = window.__CODEX_MONITOR_PRICING__ || {};
  delete window.__CODEX_MONITOR_PRICING__;
  let pending;
  registry.pricingStore = Object.freeze({
    read: () => value,
    error: () => error,
    async save(settings) {
      if (pending) throw new Error("正在保存计费设置，请稍候。");
      if (typeof window.__codexUsageMonitorSavePricing !== "function") {
        throw new Error("无法连接本地监视器，请从监视器快捷方式重新启动。");
      }
      // A surviving fixed-price backend accepts the save but strips tier fields.
      if (!supportsTiers && settings.rules?.some(rule => rule.tier)) {
        throw new Error("当前监视器后台不支持阶梯计费。请重新运行监视器快捷方式后再保存。");
      }
      if (!supportsRounding && settings.rules?.some(rule => rule.roundPerRequest)) {
        throw new Error("当前监视器后台不支持逐笔舍入。请重新运行监视器快捷方式后再保存。");
      }
      const id = window.crypto.randomUUID();
      try {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("保存超时，请检查监视器是否在运行。")), 10000);
          pending = { id, timer, resolve, reject };
          window.__codexUsageMonitorSavePricing(JSON.stringify({ id, settings, base: value }));
        });
      } finally {
        clearTimeout(pending?.timer);
        pending = null;
      }
    },
    apply(next, id, failure) {
      if (!failure || JSON.stringify(next) !== JSON.stringify(value)) value = next;
      if (!failure) error = "";
      if (pending && pending.id === id) {
        if (failure) pending.reject(new Error(failure));
        else pending.resolve();
      }
    },
  });
})();
