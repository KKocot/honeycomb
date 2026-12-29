import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { clean, detail, record } from "./record.mjs";

const demo = process.env.DEMO;
const results_file = join(process.env.RUNNER_TEMP, "e2e.json");

function* find_tests(suites, status) {
  for (const suite of suites ?? []) {
    yield* find_tests(suite.suites, status);
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        if (test.status === status) yield { spec, test };
      }
    }
  }
}

function describe({ spec, test }) {
  const message =
    test.results.findLast((result) => result.error)?.error.message ??
    "brak komunikatu";
  return `- ${spec.file}:${spec.line} ${spec.title}: ${clean(message).slice(0, 300)}`;
}

if (!existsSync(results_file)) {
  record({
    check: "testy e2e",
    target: demo,
    status: "FAIL",
    note: "brak wynikow: testy nie wystartowaly",
  });
} else {
  const {
    stats,
    suites,
    errors = [],
  } = JSON.parse(readFileSync(results_file, "utf8"));
  const { expected, unexpected, flaky, skipped } = stats;
  const failed = unexpected > 0 || expected + flaky === 0 || errors.length > 0;
  record({
    check: "testy e2e",
    target: demo,
    status: failed ? "FAIL" : "PASS",
    seconds: Math.round(stats.duration / 1000),
    note: `zielone ${expected}, czerwone ${unexpected}, flaky ${flaky}, pominiete ${skipped}`,
  });

  const red = [...find_tests(suites, "unexpected")].map(describe);
  const unstable = [...find_tests(suites, "flaky")].map(describe);
  if (red.length > 0) detail(`\n#### ${demo}: czerwone\n\n${red.join("\n")}`);
  if (unstable.length > 0)
    detail(`\n#### ${demo}: flaky\n\n${unstable.join("\n")}`);
  for (const { message } of errors)
    detail(`- blad uruchomienia: ${clean(message).slice(0, 300)}`);
}
