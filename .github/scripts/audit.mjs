import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { dependency_paths, parse_lock, split_id } from "./lockfile.mjs";
import { detail, record, table } from "./record.mjs";
import { REGISTRY, post_json } from "./registry.mjs";

const SEVERITIES = ["critical", "high", "moderate", "low", "info"];
const BLOCKING = ["critical", "high"];

async function find_advisories(ids) {
  const npm_root = execFileSync("npm", ["root", "-g"], {
    encoding: "utf8",
  }).trim();
  const semver = createRequire(join(npm_root, "npm", "package.json"))("semver");

  const versions = new Map();
  for (const id of ids) {
    const { name, version } = split_id(id);
    versions.set(name, [...(versions.get(name) ?? []), version]);
  }

  const url = `${REGISTRY}-/npm/v1/security/advisories/bulk`;
  const response = await post_json(url, Object.fromEntries(versions));
  return Object.entries(response).flatMap(([name, advisories]) =>
    advisories.flatMap(
      ({ severity, title, url: source, vulnerable_versions }) =>
        (versions.get(name) ?? [])
          .filter((version) =>
            semver.satisfies(version, vulnerable_versions, {
              includePrerelease: true,
            }),
          )
          .map((version) => ({
            severity,
            id: `${name}@${version}`,
            title,
            source,
          })),
    ),
  );
}

async function audit() {
  const lock_text = readFileSync("pnpm-lock.yaml", "utf8");
  const findings = await find_advisories(parse_lock(lock_text).keys());
  const count = (severity) =>
    findings.filter((entry) => entry.severity === severity).length;

  const blocking = findings.filter(({ severity }) =>
    BLOCKING.includes(severity),
  );
  blocking.sort(
    (a, b) => a.severity.localeCompare(b.severity) || a.id.localeCompare(b.id),
  );
  if (blocking.length > 0) {
    const paths = dependency_paths(lock_text);
    const rows = blocking.map(({ severity, id, title, source }) => [
      severity,
      id,
      paths.get(id) ?? "brak sciezki",
      title,
      source,
    ]);
    detail(`\n### Audyt: critical i high\n`);
    detail(table(["Waga", "Paczka", "Sciezka", "Opis", "Zrodlo"], rows));
  }

  record({
    check: "audyt",
    status: blocking.length > 0 ? "FAIL" : "PASS",
    note: SEVERITIES.map((severity) => `${severity} ${count(severity)}`).join(
      ", ",
    ),
  });
}

await audit().catch((error) => {
  record({
    check: "audyt",
    status: "FAIL",
    note: `przerwany: ${error.message}`,
  });
});
