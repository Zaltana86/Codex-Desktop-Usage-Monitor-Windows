(() => {
  const registry = window.__CODEX_USAGE_MONITOR_MODULES__ ||= {};
  const buckets = ["input", "cached", "output", "reasoning"];
  const clean = value => typeof value === "string" ? value.trim() : "";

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
      const normalized = { name, model };
      for (const bucket of buckets) {
        const rate = clean(profile[bucket]);
        if (!/^(?:\d{1,9}(?:\.\d{1,6})?|\.\d{1,6})$/.test(rate)) return null;
        normalized[bucket] = rate.startsWith(".") ? "0" + rate : rate;
      }
      result.push(normalized);
    }
    return result;
  }

  // Rates are CNY per million tokens, with up to six decimal places.
  // Accumulate in 10^-12 yuan and only convert for display after aggregation.
  function scaledRate(rate) {
    const [whole, fraction = ""] = rate.split(".");
    return BigInt(whole + fraction.padEnd(6, "0"));
  }
  const yuan = amount => Number(String(amount) + "e-12");

  function calculate(rows, profiles) {
    const rates = new Map((normalize(profiles) ?? []).map(profile => [profile.model, profile]));
    const missing = new Set();
    const totals = { tokens: 0, input: 0, cached: 0, output: 0, reasoning: 0, requests: 0 };
    const amounts = { input: 0n, cached: 0n, output: 0n, reasoning: 0n };

    for (const row of Array.isArray(rows) ? rows : []) {
      const model = clean(row?.model).toLowerCase() || "unknown";
      const rate = rates.get(model) ?? rates.get("*");
      if (!row || !buckets.every(key => Number.isSafeInteger(row[key]) && row[key] >= 0)
          || row.cached > row.input || row.reasoning > row.output) {
        missing.add(model);
        continue;
      }
      const net = {
        input: row.input - row.cached, cached: row.cached,
        output: row.output - row.reasoning, reasoning: row.reasoning,
      };
      totals.requests += Number.isSafeInteger(row.requests) && row.requests > 0 ? row.requests : 0;
      totals.tokens += row.input + row.output;
      if (!rate) missing.add(model);
      for (const key of buckets) {
        totals[key] += net[key];
        if (rate) amounts[key] += BigInt(net[key]) * scaledRate(rate[key]);
      }
    }

    // Never present a partially priced conversation as a complete estimate.
    const priced = missing.size === 0;
    const fees = {};
    let sum = 0n;
    for (const key of buckets) {
      fees[key] = priced ? yuan(amounts[key]) : null;
      sum += amounts[key];
    }
    return { ...totals, cost: priced ? yuan(sum) : null, missing: [...missing], fees };
  }

  registry.pricing = Object.freeze({ normalize, calculate });
})();
