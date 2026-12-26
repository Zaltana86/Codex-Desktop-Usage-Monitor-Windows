// The tracker owns deduplication and turn attribution. Never retain prompt or tool text here.
export function modelName(value) {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 128) : null;
}

function addRow(map, usage) {
  const model = usage.model || "未知模型";
  let row = map.get(model);
  if (!row) {
    row = { model, input: 0, cached: 0, output: 0, reasoning: 0, requests: 0 };
    map.set(model, row);
  }
  const input = usage.inputTokens ?? (usage.outputTokens == null ? null : usage.tokens - usage.outputTokens);
  const output = usage.outputTokens ?? (input == null ? null : usage.tokens - input);
  const cached = usage.cachedInputTokens;
  const reasoning = usage.reasoningOutputTokens;
  row.requests++;
  if (input == null || output == null || input < 0 || output < 0 || input + output !== usage.tokens) {
    // Older counters sometimes carry only the total. Do not silently charge these as input.
    row.incomplete = true;
    delete row.samples;
    row.unclassified = (row.unclassified ?? 0) + usage.tokens;
    return;
  }
  if ((cached == null && input > 0) || (reasoning == null && output > 0)
    || cached > input || reasoning > output) row.incomplete = true;
  // The renderer can change thresholds without replaying logs. Only multi-request
  // rows need tuples [total input, cached input, total output, reasoning output].
  if (row.incomplete) delete row.samples;
  else if (row.requests > 1) {
    row.samples ??= [[row.input, row.cached, row.output, row.reasoning]];
    row.samples.push([input, cached ?? 0, output, reasoning ?? 0]);
  }
  row.input += input;
  row.output += output;
  if (cached <= input) row.cached += cached ?? 0;
  if (reasoning <= output) row.reasoning += reasoning ?? 0;
}

// Only borrow classifications when the total identifies exactly one compatible pair in this turn.
function fillCategories(records, snapshots) {
  const keys = ["inputTokens", "cachedInputTokens", "outputTokens", "reasoningOutputTokens"];
  if (!snapshots.length || !records.some(row => keys.some(key => row[key] == null))) return records;
  const unique = rows => {
    const index = new Map();
    for (const row of rows) index.set(row.tokens, index.has(row.tokens) ? null : row);
    return index;
  };
  const requests = unique(records), fallback = unique(snapshots);
  return records.map(row => {
    const match = fallback.get(row.tokens);
    if (!match || !requests.get(row.tokens) || (match.model && row.model && row.model !== match.model)) return row;
    if (keys.some(key => row[key] != null && match[key] != null && row[key] !== match[key])) return row;
    const merged = { ...row };
    for (const key of keys) merged[key] ??= match[key];
    return merged;
  });
}

// Keep the full aggregate even when the per-turn details have fallen out of the window.
// Legacy snapshots and modern records are paired with the same rule as the upstream meter.
export function buildTurnLedger(turns, snapshots, records, mergeRecords, activeId, index) {
  const ids = new Set([...(turns?.keys() || []), ...snapshots.keys(), ...(records?.keys() || [])]);
  if (!ids.size) return null;
  const time = id => {
    const turn = turns?.get(id);
    return turn?.startAt ?? turn?.contextAt ?? records?.get(id)?.[0]?.timestamp
      ?? snapshots.get(id)?.[0]?.timestamp ?? turn?.activityAt ?? 0;
  };
  const ordered = [...ids].filter(Boolean).sort((a, b) => time(a) - time(b));
  const history = [];
  const total = new Map();
  const firstRecent = Math.max(0, ordered.length - 20);
  let number = 0;
  for (const id of [null, ...ordered]) {
    // A snapshot without a turn ID contributes to totals only.
    if (id) number++;
    const rows = number > firstRecent ? new Map() : null;
    const fallback = snapshots.get(id) || [];
    const batch = mergeRecords(fillCategories(records?.get(id) || [], fallback), fallback, "tokens");
    // Internal only: retain references to reconciled child events, never send raw events to the panel.
    if (index && id) index.numbers.set(id, number);
    if (index?.batches) index.batches.set(id, batch);
    for (const usage of batch) {
      addRow(total, usage);
      if (rows) addRow(rows, usage);
    }
    if (rows) history.unshift({ number, rows: [...rows.values()] });
  }
  return {
    number, running: Boolean(activeId && activeId === ordered.at(-1)),
    current: history[0]?.rows || [], total: [...total.values()], history,
  };
}

// The upstream traversal visits each descendant once, parents first. Keep each
// thread's own ledger immutable so opening a child in another window won't add it twice.
export function familyLedger(main, turns, outputRate) {
  const base = main.turnLedger;
  const numbers = main.ledgerIndex?.numbers ?? new Map();
  const owners = new Map(numbers);
  const recent = new Map();
  const children = new Map();
  const recentReviews = new Map();
  const reviews = new Map();
  let unassigned = 0;
  const latest = base?.number ?? 0;
  let sessionTokens = main.ledgerIndex?.previousOutput?.tokens ?? 0;
  let sessionMs = main.ledgerIndex?.previousOutput?.durationMs ?? 0;
  let generated = 0, milliseconds = 0;
  function sample(owner, samples) {
    const { tokens, durationMs } = outputRate(samples);
    if (durationMs > 0) {
      sessionTokens += tokens;
      sessionMs += durationMs;
      if (owner === latest) {
        generated += tokens;
        milliseconds += durationMs;
      }
    }
  }
  const turnIds = [];
  for (const [id, number] of numbers) turnIds[number] = id;
  const currentId = turnIds[latest];
  if (currentId) sample(latest, main.samplesByTurn?.get(currentId) || []);
  return {
    add(child, childTurns, review = false) {
      const byTurn = review ? recentReviews : recent;
      // A child can relay a parent id to its own children even without usage.
      for (const [id, turn] of childTurns || []) {
        const owner = numbers.get(turn.rootTurnId) ?? owners.get(turn.parentTurnId);
        if (owner) owners.set(id, owner);
      }
      const samplesByOwner = new Map();
      for (const [id, batch] of child?.ledgerIndex?.batches || []) {
        let owner = owners.get(id);
        // Some rollouts link the child only in a response record.
        if (id && !owner) {
          for (const event of batch) {
            owner = numbers.get(event.rootTurnId) ?? owners.get(event.parentTurnId);
            if (owner) {
              owners.set(id, owner);
              break;
            }
          }
        }
        const end = turns?.get(turnIds[owner])?.endAt ?? Infinity;
        for (const event of batch) {
          addRow(review ? reviews : children, event);
          if (!owner || event.timestamp > end) {
            unassigned += event.tokens;
          } else if (owner > latest - 20) {
            if (!byTurn.has(owner)) byTurn.set(owner, new Map());
            addRow(byTurn.get(owner), event);
          }
        }
        if (owner && !review) {
          for (const item of child.samplesByTurn?.get(id) || []) {
            if (item.timestamp > end) continue;
            if (!samplesByOwner.has(owner)) samplesByOwner.set(owner, []);
            samplesByOwner.get(owner).push(item);
          }
        }
      }
      // Merge overlapping intervals within one agent and parent turn only.
      for (const [owner, samples] of samplesByOwner) sample(owner, samples);
    },
    finish(turnTimes) {
      if (!base && !children.size && !reviews.size) return null;
      // Attach only the main thread's timings to a fresh history. Live clocks
      // advance even when cached token rows stay unchanged between samples.
      const history = (base?.history || []).map(({ number, rows }) => ({
        number, ...turnTimes.get(turnIds[number]),
        rows: [...rows, ...(recent.get(number)?.values() || []), ...(recentReviews.get(number)?.values() || [])],
      }));
      const result = { ...base, history };
      if (children.size || reviews.size) {
        result.number = latest;
        result.current = history[0]?.rows || [];
        if (children.size) {
          result.childTotal = [...children.values()];
          result.childCurrent = [...(recent.get(latest)?.values() || [])];
        }
        if (reviews.size) {
          result.reviewTotal = [...reviews.values()];
          result.reviewCurrent = [...(recentReviews.get(latest)?.values() || [])];
        }
        result.total = [...(base?.total || []), ...children.values(), ...reviews.values()];
        result.unassigned = unassigned;
      }
      if (milliseconds) result.averageSpeed = generated * 1000 / milliseconds;
      if (sessionMs) result.sessionAverageSpeed = sessionTokens * 1000 / sessionMs;
      return result;
    },
  };
}
