import {
  appendFileSync,
  existsSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const {
  RUNNER_TEMP,
  NEEDS,
  ONLY,
  HAS_SMOKE,
  GITHUB_SHA,
  GITHUB_EVENT_NAME,
  GITHUB_STEP_SUMMARY,
} = process.env;
const results_dir = join(RUNNER_TEMP, "results");
// Podsumowanie joba ma limit 1 MiB, pelny raport zostaje w artefakcie.
const SUMMARY_LIMIT = 900_000;
const JOB_ORDER = ["deps", "quality", "e2e", "docker", "smoke"];

const needs = JSON.parse(NEEDS);
const files = existsSync(results_dir) ? readdirSync(results_dir).sort() : [];
const read = (file) => readFileSync(join(results_dir, file), "utf8");
const job_of = (file) => JOB_ORDER.find((job) => file.startsWith(job)) ?? file;
const by_job = (a, b) =>
  JOB_ORDER.indexOf(job_of(a)) - JOB_ORDER.indexOf(job_of(b));

const rows = files
  .filter((file) => file.endsWith(".tsv"))
  .sort(by_job)
  .flatMap((file) =>
    read(file)
      .split("\n")
      .filter(Boolean)
      .map((line) => {
        const [check, target, status, seconds, note = ""] = line.split("\t");
        return { job: job_of(file), check, target, status, seconds, note };
      }),
  );

function is_expected(job) {
  if (job === "deps") return true;
  if (job === "smoke") return ONLY === "smoke" || HAS_SMOKE === "true";
  return ONLY === "all" || ONLY === job;
}

function job_status(job) {
  const { result } = needs[job];
  if (!is_expected(job)) return "POMINIETY";
  return result === "success" ? "PASS" : "FAIL";
}

const jobs = JOB_ORDER.map((job) => ({
  job,
  check: "caly job",
  target: "-",
  status: job_status(job),
  seconds: "",
  note: needs[job].result,
}));

function to_table(header, lines) {
  const format = (cells) => `| ${cells.join(" | ")} |`;
  return [
    format(header),
    format(header.map(() => "---")),
    ...lines.map(format),
  ].join("\n");
}

function workspace_table() {
  const quality = rows.filter(
    ({ job, target }) => job === "quality" && target !== "-",
  );
  const checks = [...new Set(quality.map(({ check }) => check))];
  const targets = [...new Set(quality.map(({ target }) => target))].sort();
  if (targets.length === 0) return "Brak wynikow.";
  const status_of = (target, check) =>
    quality.find((row) => row.target === target && row.check === check)
      ?.status ?? "-";
  const lines = targets.map((target) => [
    target,
    ...checks.map((check) => status_of(target, check)),
  ]);
  return to_table(["Workspace", ...checks], lines);
}

const failed = [...jobs, ...rows].filter(({ status }) => status === "FAIL");
const report = [
  `# CI honeycomb: ${failed.length > 0 ? "CZERWONY" : "ZIELONY"}`,
  "",
  `- commit: ${GITHUB_SHA}`,
  `- wyzwalacz: ${GITHUB_EVENT_NAME}, zakres: ${ONLY}`,
  "- UWAGA i BRAK nie zmieniaja wyniku, FAIL zawsze tak",
  "",
  to_table(
    ["Job", "Sprawdzenie", "Cel", "Wynik", "Czas (s)", "Uwagi"],
    [...jobs, ...rows].map((row) => [
      row.job,
      row.check,
      row.target,
      row.status,
      row.seconds,
      row.note,
    ]),
  ),
  "",
  "## Jakosc per workspace",
  "",
  workspace_table(),
  ...files
    .filter((file) => file.endsWith(".md"))
    .sort(by_job)
    .flatMap((file) => [
      "",
      `## Szczegoly: ${file.replace(/\.md$/, "")}`,
      read(file),
    ]),
  "",
].join("\n");

writeFileSync(join(RUNNER_TEMP, "report.md"), report);
appendFileSync(GITHUB_STEP_SUMMARY, report.slice(0, SUMMARY_LIMIT));
console.log(report);

if (failed.length > 0) {
  const names = failed.map(
    ({ job, check, target }) => `${job}/${check}/${target}`,
  );
  console.log(`::error::${names.slice(0, 20).join(", ")}`);
  process.exitCode = 1;
}
