import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { releaseVersion } from "../scripts/release-version.mjs";

const source = new URL("../", import.meta.url);
const version = fs.readFileSync(new URL("VERSION", source), "utf8").trim();
const next = (Number(version.split(".")[0]) + 1) + ".0.0";
const notes = "## 更新\n\n- 测试发布说明。\n";
function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "monitor-release-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const name of ["VERSION", "CHANGELOG.md", "package.json", "package-lock.json", "assets/usage-constants.js", "scripts/usage-client.mjs"]) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.copyFileSync(new URL(name, source), path.join(dir, name));
  }
  fs.writeFileSync(path.join(dir, "description.md"), notes);
  return dir;
}

test("release preparation synchronizes all five version sources, preserving release notes", t => {
  const dir = setup(t);
  const old = fs.readFileSync(path.join(dir, "CHANGELOG.md"), "utf8").replace(/\r/g, "");
  releaseVersion(dir, "preview", "v" + next);
  releaseVersion(dir, "check", "v" + version);
  releaseVersion(dir, "prepare", "v" + next, new Date(2026, 0, 5));
  releaseVersion(dir, "check", "v" + next);
  const history = fs.readFileSync(path.join(dir, "CHANGELOG.md"), "utf8");
  assert.ok(history.includes("## " + next + " - 2026-01-05\n\n### 更新"));
  assert.ok(history.endsWith(old.slice(old.indexOf("## "))));
  assert.equal(fs.readFileSync(path.join(dir, "description.md"), "utf8"), notes);
  assert.throws(() => releaseVersion(dir, "prepare", "v" + next), /higher/);
  assert.throws(() => releaseVersion(dir, "prepare", "v" + next.replace(/0$/, "1")), /description/);
});

test("reject invalid tags, empty notes and mismatched versions without partial writes", t => {
  const dir = setup(t);
  const read = () => fs.readFileSync(path.join(dir, "VERSION"), "utf8").trim();
  assert.throws(() => releaseVersion(dir, "check", "v" + next), /tag/);
  for (const tag of ["v1.2", "v01.1.1", "v2.1.1-rc.1", version, "v1.0.0.0"]) {
    assert.throws(() => releaseVersion(dir, "check", tag), /stable/);
  }
  fs.writeFileSync(path.join(dir, "description.md"), "  <!-- TODO -->\n");
  assert.throws(() => releaseVersion(dir, "prepare", "v" + next), /description/);
  fs.writeFileSync(path.join(dir, "description.md"), notes);
  fs.writeFileSync(path.join(dir, "scripts/usage-client.mjs"), "wrong");
  assert.throws(() => releaseVersion(dir, "prepare", "v" + next), /mismatch/);
  assert.equal(read(), version);
});
