/**
 * run-unit-tests.mjs
 *
 * Runs every file under tests/unit in its OWN bun process.
 *
 * Why not plain `bun test tests/unit`? Several suites call `mock.module(...)`
 * (e.g. stubbing "@/lib/prisma"). Bun's module mocks are process-global and are
 * not unwound between files, so whichever file registers a stub first poisons
 * every file loaded after it — 34 tests failed together while all of them passed
 * individually. Isolating per file removes that cross-talk and makes a green run
 * mean something.
 *
 * Exits non-zero if any file fails, and prints a per-file summary of failures.
 */
import { spawnSync } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = "tests/unit";

function collect(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...collect(full));
    else if (entry.endsWith(".test.ts") || entry.endsWith(".test.tsx")) out.push(full);
  }
  return out.sort();
}

const files = collect(ROOT);
const env = {
  ...process.env,
  // The scratch Postgres container (docker-compose.dev.yml, port 5434) so a
  // test run can never touch the development database. An explicitly provided
  // DATABASE_URL wins, which is how CI points this at its own service.
  DATABASE_URL:
    process.env.DATABASE_URL
    ?? "postgresql://mrms:mrms_dev_password@localhost:5434/mrms_scratch?schema=public",
  // No calls to the leaked password service from tests (lib/auth/leaked-password.ts);
  // its own test passes a stand-in fetch.
  PASSWORD_LEAK_CHECK: process.env.PASSWORD_LEAK_CHECK ?? "off",
  // Test accounts are ADMIN without two-step sign-in; the policy's own test
  // passes its date in (lib/auth/two-step-policy.ts), so the suite does not
  // start failing on the day the requirement begins.
  TWO_STEP_REQUIRED_FROM: process.env.TWO_STEP_REQUIRED_FROM ?? "off",
};

let pass = 0, fail = 0, skip = 0;
const failed = [];
const crashed = [];

for (const file of files) {
  const res = spawnSync("bun", ["test", file, "--timeout", "30000"], { env, encoding: "utf8" });
  const text = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  const num = (re) => Number((text.match(re) ?? [])[1] ?? 0);
  // Bun's own summary lines (" 2 pass", " 0 fail"), not the first "N fail"
  // anywhere: a test named "a 133010 failure ..." was once read as 133010 failures.
  const p = num(/^\s*(\d+) pass\s*$/m), f = num(/^\s*(\d+) fail\s*$/m), s = num(/^\s*(\d+) skip\s*$/m);
  pass += p; fail += f; skip += s;
  // A crash AFTER every assertion has run is not a failing test. Bun aborts on
  // exit for at least one file that only imports the PDF templates — the
  // library's teardown, in bun, on a suite that asserts and renders nothing —
  // and it does so about one run in three. Counting that as a failure made a
  // green codebase report red at random, which is worse than the crash: it
  // teaches you to re-run the suite instead of reading it.
  //
  // The distinction is whether bun printed a summary. If it did, the file ran
  // to completion and its result is the pass/fail count; the signal is noted
  // and nothing else. If it did not, the process died mid-suite and that IS a
  // failure, whatever it managed to print first.
  const completed = /\d+ pass/.test(text);
  const crashedAfterCompleting = f === 0 && completed && res.status !== 0;
  if (crashedAfterCompleting) {
    crashed.push({ file, signal: res.signal, status: res.status });
  } else if (f > 0 || res.status !== 0) {
    failed.push({ file, f, status: res.status, signal: res.signal });
    process.stdout.write(`FAIL ${file} (${f}) exit=${res.status} signal=${res.signal ?? "-"}\n`);
    if (f === 0) process.stdout.write(text.split("\n").slice(-25).join("\n") + "\n");
  }
}

console.log(`\nunit tests — ${pass} pass, ${skip} skip, ${fail} fail across ${files.length} files`);
if (crashed.length) {
  console.log("crashed on exit after passing (not counted as failures):");
  for (const { file, signal, status } of crashed) {
    console.log(`  ${file}: ${signal ?? `exit ${status}`}`);
  }
}
if (failed.length) {
  console.log("failing files:");
  for (const { file, f, status, signal } of failed) console.log(`  ${file}: ${f} fail (exit ${status}${signal ? `, ${signal}` : ""})`);
  process.exit(1);
}
