import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compareVersions } from "./auto-updater.mjs";

const project = "codex-token-monitor-windows";
const versionPattern = /^(?:0|[1-9]\d{0,5})(?:\.(?:0|[1-9]\d{0,5})){2}$/;
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

export function releaseVersion(directory, command, tag, date = new Date()) {
  const read = name => fs.readFileSync(path.join(directory, name), "utf8");
  const current = read("VERSION").trim();
  const version = tag?.slice(1);
  if (!tag?.startsWith("v") || !versionPattern.test(version) || !versionPattern.test(current)) {
    throw new Error("Expected a stable tag vX.Y.Z and a numeric VERSION.");
  }
  if (command === "check") {
    if (version !== current) throw new Error("Release tag does not match VERSION.");
  } else if (command === "prepare" || command === "preview") {
    if (compareVersions(version, current) <= 0) throw new Error("The new version must be higher than VERSION.");
  } else {
    throw new Error("Expected check, preview or prepare.");
  }

  const notes = read("description.md").replace(/\r\n/g, "\n").trim();
  if (!notes.replace(/<!--[\s\S]*?-->/g, "").trim() || Buffer.byteLength(notes) > 125000) {
    throw new Error("description.md must contain release notes and fit in the GitHub release body.");
  }

  const pkg = JSON.parse(read("package.json"));
  const lock = JSON.parse(read("package-lock.json"));
  for (const meta of [pkg, lock, lock.packages?.[""]]) {
    if (meta?.name !== project || meta.version !== current) throw new Error("Package metadata differs from VERSION.");
    meta.version = version;
  }
  const updates = new Map([
    ["VERSION", version + "\n"],
    ["package.json", JSON.stringify(pkg, null, 2) + "\n"],
    ["package-lock.json", JSON.stringify(lock, null, 2) + "\n"],
  ]);
  for (const [file, pattern] of [
    ["assets/usage-constants.js", /VERSION: "([\d.]+)"/g],
    ["scripts/usage-client.mjs", /clientInfo: \{ name: "codex-token-monitor", title: "Codex Token Monitor", version: "([\d.]+)"/g],
  ]) {
    const source = read(file);
    const matches = [...source.matchAll(pattern)];
    if (matches.length !== 1 || matches[0][1] !== current) throw new Error("Version mismatch in " + file);
    updates.set(file, source.replace(pattern, match => match.replace(current, version)));
  }
  if (command === "check") return;
  const history = read("CHANGELOG.md").replace(/\r\n/g, "\n");
  if (!history.startsWith("# Changelog\n") || history.includes("\n## " + version + " - ")) {
    throw new Error("Check the CHANGELOG.md heading and version history.");
  }
  if (history.includes("\n" + notes + "\n")) throw new Error("Update description.md for the new release.");
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, "0")).join("-");
  const entry = notes.replace(/^(#{1,5}) /gm, "#$1 ");
  if (history.includes("\n" + entry + "\n")) throw new Error("Update description.md for the new release.");
  updates.set("CHANGELOG.md", "# Changelog\n\n## " + version + " - " + day + "\n\n" + entry + "\n\n" + history.slice("# Changelog".length).trimStart());
  // All inputs are validated before the first write. Preview never modifies the checkout.
  if (command === "prepare") {
    for (const [name, content] of updates) fs.writeFileSync(path.join(directory, name), content, "utf8");
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  releaseVersion(root, process.argv[2], process.argv[3]);
  console.log("Release metadata OK: " + process.argv[3]);
}
