import crypto from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";

export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const MAX_RELEASE_BYTES = 64 * 1024 * 1024;
const MAX_RELEASE_METADATA_BYTES = 1024 * 1024;
const REPOSITORY_PATH = "/Zaltana86/Codex-Desktop-Usage-Monitor-Windows";
export const RELEASE_API_URL = `https://api.github.com/repos${REPOSITORY_PATH}/releases/latest`;
const VERSION_PATTERN = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const DIGEST_PATTERN = /^sha256:([a-f0-9]{64})$/i;

// Source checkouts and custom installs share preferences with the installed
// monitor, but only the default versioned copy may replace itself.
export function isInstalledMonitor(root, environment = process.env) {
  const localAppData = environment?.LOCALAPPDATA;
  if (typeof root !== "string" || !root || typeof localAppData !== "string" || !path.isAbsolute(localAppData)) return false;
  const resolved = path.resolve(root);
  const version = path.basename(resolved);
  if (!VERSION_PATTERN.test(version)) return false;
  const suffix = path.join("Programs", "CodexTokenMonitor", version);
  if (path.relative(path.join(localAppData, suffix), resolved)) return false;
  try {
    // Reject a version directory redirected to a checkout via a junction.
    const expected = path.join(realpathSync.native(localAppData), suffix);
    if (path.relative(expected, realpathSync.native(resolved)) || existsSync(path.join(resolved, ".git"))) return false;
    return readFileSync(path.join(resolved, "VERSION"), "utf8").trim() === version;
  } catch {
    return false;
  }
}

function withAbort(signal, operation) {
  if (signal.aborted) return Promise.reject(signal.reason);
  return new Promise((resolve, reject) => {
    const finish = (callback, value) => {
      signal.removeEventListener("abort", onAbort);
      callback(value);
    };
    const onAbort = () => finish(reject, signal.reason);
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      Promise.resolve(operation()).then(value => finish(resolve, value), error => finish(reject, error));
    } catch (error) { finish(reject, error); }
  });
}

async function readResponseBody(response, signal, maximumBytes, onChunk) {
  if (!response.body) throw new Error("The HTTP response body is missing.");
  const reader = response.body.getReader();
  let bytes = 0;
  let complete = false;
  try {
    while (true) {
      const { done, value } = await withAbort(signal, () => reader.read());
      if (done) { complete = true; return bytes; }
      bytes += value.byteLength;
      if (bytes > maximumBytes) throw new Error("The HTTP response body exceeded its size limit.");
      await onChunk(value);
    }
  } finally {
    if (!complete) reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function compareVersions(left, right) {
  const parse = (value) => {
    const normalized = String(value).replace(/^v/i, "");
    if (!VERSION_PATTERN.test(normalized)) throw new TypeError(`Invalid semantic version: ${value}`);
    return normalized.split(".").map(Number);
  };
  const a = parse(left);
  const b = parse(right);
  for (let index = 0; index < 3; index += 1) {
    if (a[index] !== b[index]) return a[index] > b[index] ? 1 : -1;
  }
  return 0;
}

export function selectReleaseAsset(release, currentVersion) {
  if (!release || typeof release !== "object" || release.draft !== false || release.prerelease !== false) return null;
  const tag = String(release.tag_name || "");
  const version = tag.replace(/^v/, "");
  if (tag !== `v${version}` || !VERSION_PATTERN.test(version) || compareVersions(version, currentVersion) <= 0) return null;
  const name = `codex-token-monitor-windows-${version}.zip`;
  const matches = Array.isArray(release.assets) ? release.assets.filter((asset) => asset?.name === name) : [];
  if (matches.length !== 1) throw new Error("The release does not contain exactly one expected Windows package.");
  const asset = matches[0];
  const size = Number(asset.size);
  const digestMatch = String(asset.digest || "").match(DIGEST_PATTERN);
  if (!Number.isSafeInteger(size) || size <= 0 || size > MAX_RELEASE_BYTES) throw new Error("The release package size is invalid.");
  if (!digestMatch) throw new Error("The release package has no valid GitHub SHA-256 digest.");
  const url = `https://github.com${REPOSITORY_PATH}/releases/download/v${version}/${name}`;
  if (asset.browser_download_url !== url) {
    throw new Error("The release package URL is not the expected GitHub asset URL.");
  }
  return { version, name, size, sha256: digestMatch[1].toLowerCase(), url };
}

function isAllowedDownloadUrl(value, assetUrl) {
  if (value === assetUrl) return true;
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.port) return false;
  return ["release-assets.githubusercontent.com", "objects.githubusercontent.com"].includes(url.hostname);
}

async function fetchReleaseAsset(fetchImpl, asset, signal) {
  let url = asset.url;
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    if (!isAllowedDownloadUrl(url, asset.url)) throw new Error("Unexpected GitHub release download redirect.");
    const response = await withAbort(signal, () => fetchImpl(url, {
      headers: { Accept: "application/octet-stream", "User-Agent": "codex-token-monitor-auto-updater" },
      credentials: "omit",
      redirect: "manual",
      signal,
    }));
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("Release download returned an empty redirect.");
      url = new URL(location, url).href;
      continue;
    }
    if (!response.ok || !response.body) throw new Error(`Release download failed with HTTP ${response.status}.`);
    if (!isAllowedDownloadUrl(response.url || url, asset.url)) throw new Error("Unexpected GitHub release download URL.");
    return response;
  }
  throw new Error("Release download returned too many redirects.");
}

async function writeJsonAtomic(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporary = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fs.writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
    await fs.rename(temporary, filePath);
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => {});
  }
}

async function readState(filePath) {
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile() || stat.size > 64 * 1024) return {};
    const value = JSON.parse(await fs.readFile(filePath, "utf8"));
    return value && typeof value === "object" && !Array.isArray(value) ? value : {};
  } catch (error) {
    if (error?.code === "ENOENT" || error instanceof SyntaxError) return {};
    throw error;
  }
}

async function downloadAsset(fetchImpl, asset, destination, parentSignal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error("Release download timed out.")), 120000);
  const signal = AbortSignal.any([parentSignal, controller.signal]);
  let handle;
  const hash = crypto.createHash("sha256");
  try {
    handle = await fs.open(destination, "wx");
    const response = await fetchReleaseAsset(fetchImpl, asset, signal);
    const bytes = await readResponseBody(response, signal, Math.min(asset.size, MAX_RELEASE_BYTES), async chunk => {
      hash.update(chunk);
      await handle.writeFile(chunk);
    });
    if (bytes !== asset.size) throw new Error("Release download size does not match GitHub metadata.");
    const actual = hash.digest("hex");
    if (actual !== asset.sha256) throw new Error("Release package SHA-256 does not match GitHub metadata.");
  } finally {
    clearTimeout(timer);
    await handle?.close();
  }
}

export function createAutoUpdater({
  root,
  port,
  settingsStore,
  fetchImpl = fetch,
  spawnImpl = spawn,
  now = () => Date.now(),
  environment = process.env,
  metadataTimeoutMs = 15000,
  statePath = environment.LOCALAPPDATA ? path.join(environment.LOCALAPPDATA, "CodexUsageMonitor", "token-monitor-update-state.json") : null,
} = {}) {
  if (!root || !Number.isInteger(port) || !settingsStore) throw new TypeError("Auto updater configuration is incomplete.");
  const currentVersion = path.basename(path.resolve(root));
  let timer = null;
  let inFlight = null;
  let lastEnabled = Boolean(settingsStore.current?.updateNotifications);
  let stopped = false;
  let generation = 0;
  let activeController = null;

  const cancelCheck = () => {
    generation += 1;
    activeController?.abort(new Error("Automatic update was cancelled."));
  };

  const writeStatus = async (status, extra = {}) => writeJsonAtomic(statePath, {
    schemaVersion: 1,
    checkedAt: new Date(now()).toISOString(),
    status,
    currentVersion,
    ...extra,
  });

  const check = async () => {
    if (stopped || !settingsStore.current?.updateNotifications || !statePath || !isInstalledMonitor(root, environment)) {
      return { status: "disabled" };
    }
    if (inFlight) return inFlight;
    const controller = new AbortController();
    const checkGeneration = generation;
    activeController = controller;
    const isCancelled = () => stopped || !settingsStore.current?.updateNotifications || checkGeneration !== generation;
    const requireEnabled = () => {
      if (isCancelled()) throw new Error("Automatic update was cancelled.");
      if (controller.signal.aborted) throw controller.signal.reason;
    };
    inFlight = (async () => {
      const previous = await readState(statePath);
      const checkedAt = Date.parse(String(previous.checkedAt || ""));
      if (Number.isFinite(checkedAt) && checkedAt + UPDATE_CHECK_INTERVAL_MS > now()) return { status: "not-due" };
      await writeStatus("checking");
      try {
        requireEnabled();
        const timeout = setTimeout(() => controller.abort(new Error("GitHub release metadata timed out.")), metadataTimeoutMs);
        let release;
        try {
          const response = await withAbort(controller.signal, () => fetchImpl(RELEASE_API_URL, {
            headers: { Accept: "application/vnd.github+json", "User-Agent": "codex-token-monitor-auto-updater" },
            credentials: "omit",
            redirect: "error",
            signal: controller.signal,
          }));
          if (!response.ok) throw new Error(`GitHub release check failed with HTTP ${response.status}.`);
          const declaredLength = Number(response.headers.get("content-length"));
          if (Number.isFinite(declaredLength) && declaredLength > MAX_RELEASE_METADATA_BYTES) {
            response.body?.cancel().catch(() => {});
            throw new Error("GitHub release metadata is too large.");
          }
          const chunks = [];
          await readResponseBody(response, controller.signal, MAX_RELEASE_METADATA_BYTES, chunk => chunks.push(Buffer.from(chunk)));
          release = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } finally { clearTimeout(timeout); }
        requireEnabled();
        const asset = selectReleaseAsset(release, currentVersion);
        if (!asset) {
          await writeStatus("up-to-date");
          return { status: "up-to-date" };
        }
        const updateDirectory = path.join(path.dirname(statePath), "token-monitor-updates");
        await fs.mkdir(updateDirectory, { recursive: true });
        const archivePath = path.join(updateDirectory, `${asset.name}.${process.pid}.${now()}.download`);
        try {
          requireEnabled();
          await downloadAsset(fetchImpl, asset, archivePath, controller.signal);
          requireEnabled();
          const powerShell = environment.CODEX_USAGE_POWERSHELL_PATH || "pwsh.exe";
          const script = path.join(root, "scripts", "auto-update.ps1");
          const args = ["-NoLogo", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", script,
            "-ArchivePath", archivePath, "-ExpectedSha256", asset.sha256, "-Version", asset.version, "-Port", String(port)];
          await writeStatus("installing", { latestVersion: asset.version });
          requireEnabled();
          if (!isInstalledMonitor(root, environment)) throw new Error("The current installation changed during the update.");
          const worker = path.join(root, "scripts", "auto-update-worker.mjs");
          const child = spawnImpl(process.execPath, [worker, statePath, asset.version, powerShell, ...args], {
            detached: true, windowsHide: true, stdio: "ignore",
          });
          await new Promise((resolve, reject) => {
            child.once("spawn", resolve);
            child.once("error", reject);
          });
          child.unref?.();
          return { status: "installing", version: asset.version };
        } catch (error) {
          await fs.rm(archivePath, { force: true }).catch(() => {});
          throw error;
        }
      } catch (error) {
        if (isCancelled()) {
          await writeStatus("cancelled").catch(() => {});
          return { status: "cancelled" };
        }
        const message = String(error?.message || "Update failed").slice(0, 500);
        await writeStatus("error", { error: message }).catch(() => {});
        console.error(`[usage-monitor] automatic update failed: ${message}`);
        return { status: "error", error: message };
      }
    })().finally(() => { inFlight = null; activeController = null; });
    return inFlight;
  };

  return {
    check,
    start() {
      if (timer || !isInstalledMonitor(root, environment)) return;
      stopped = false;
      check().catch(() => {});
      timer = setInterval(() => check().catch(() => {}), 60 * 60 * 1000);
      timer.unref?.();
    },
    settingsChanged(value) {
      const enabled = Boolean(value?.updateNotifications);
      const newlyEnabled = enabled && !lastEnabled;
      lastEnabled = enabled;
      if (!enabled) cancelCheck();
      if (newlyEnabled) {
        const enabledGeneration = generation;
        // Wait for cancellation to settle, then respect the same 24-hour
        // interval as startup and scheduled checks, even after a rapid toggle.
        return Promise.resolve(inFlight).catch(() => {}).then(() => {
          if (!stopped && settingsStore.current?.updateNotifications && enabledGeneration === generation) {
            return check();
          }
        }).catch(() => {});
      }
    },
    stop() { stopped = true; cancelCheck(); if (timer) clearInterval(timer); timer = null; },
  };
}
