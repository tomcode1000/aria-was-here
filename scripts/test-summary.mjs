// Reads `gno test -v` output on stdin, and optionally the game server's node test
// output (TAP) from a file, and writes the files the README badge reads:
//   docs/assets/test-summary.json  (counts per package and per test)
//   docs/assets/test-badge.json    (shields.io endpoint)
// Usage: gno test ./... -v 2>&1 | node scripts/test-summary.mjs [node-tap.txt]
import { readFileSync, writeFileSync } from "node:fs";

const out = readFileSync(0, "utf8");
const tests = [];
let pending = [];
for (const line of out.split(/\r?\n/)) {
  const m = line.match(/^--- (PASS|FAIL): (\S+)/);
  if (m) pending.push({ name: m[2], status: m[1].toLowerCase() });
  const p = line.match(/^(ok|FAIL)\s+\.\/(\S+)/);
  if (p) {
    for (const t of pending) tests.push({ package: p[2], ...t });
    pending = [];
  }
}
if (process.argv[2]) {
  for (const line of readFileSync(process.argv[2], "utf8").split(/\r?\n/)) {
    const m = line.match(/^(ok|not ok) \d+ - (.+?)(?: # .*)?$/); // top level only: no indent
    if (m) tests.push({ package: "server (node)", name: m[2], status: m[1] === "ok" ? "pass" : "fail" });
  }
}
tests.sort((a, b) => a.package.localeCompare(b.package)); // packages finish in any order
const passed = tests.filter((t) => t.status === "pass").length;
const failed = tests.length - passed;
const packages = [...new Set(tests.map((t) => t.package))].sort().map((pkg) => ({
  package: pkg,
  tests: tests.filter((t) => t.package === pkg).length,
}));

if (tests.length === 0) {
  console.error("test-summary: no test results found on stdin");
  process.exit(1);
}
writeFileSync(
  "docs/assets/test-summary.json",
  JSON.stringify({ total: tests.length, passed, failed, packages, tests }, null, 2) + "\n",
);
writeFileSync(
  "docs/assets/test-badge.json",
  JSON.stringify({
    schemaVersion: 1,
    label: "tests",
    message: failed ? `${passed}/${tests.length} passing` : `${passed} passing`,
    color: failed ? "red" : "brightgreen",
  }) + "\n",
);
console.log(`test-summary: ${passed}/${tests.length} passing across ${packages.length} packages`);
if (failed) process.exit(1);
