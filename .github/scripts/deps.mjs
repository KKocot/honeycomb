import { execFileSync } from "node:child_process";
import { createPublicKey, verify as verify_signature } from "node:crypto";
import { existsSync, globSync, readFileSync, writeFileSync } from "node:fs";
import {
  lock_integrity,
  parse_lock,
  source_problem,
  split_id,
} from "./lockfile.mjs";
import { attach, clean, detail, record, table } from "./record.mjs";
import {
  REGISTRY,
  fetch_json,
  map_limit,
  package_url,
  post_json,
} from "./registry.mjs";

const LOCKFILE = "pnpm-lock.yaml";
const ROOT_MANIFEST = "package.json";
const MANIFESTS = [
  ROOT_MANIFEST,
  "apps/*/package.json",
  "packages/*/package.json",
];
const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
];
const INSTALL_SCRIPTS = ["preinstall", "install", "postinstall"];
const NAME = String.raw`(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*`;
const NAME_PATTERN = new RegExp(`^${NAME}$`);
const NUMBER = String.raw`(?:0|[1-9]\d*)`;
const PRERELEASE = String.raw`(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?`;
const VERSION = String.raw`${NUMBER}\.${NUMBER}\.${NUMBER}${PRERELEASE}`;
const RANGE = String.raw`(?:\^|~|[<>]=?)?(?:${VERSION}|${NUMBER}(?:\.(?:${NUMBER}|x)){0,2})`;
const PIN_PATTERN = new RegExp(
  `^(?<selector>(?:${NAME}(?:@${RANGE})?>)?(?<name>${NAME})(?:@${RANGE})?)=(?<version>${VERSION})$`,
);

const MIN_AGE_DAYS = 3;
const RECHECK_AGE_DAYS = 7;
const DAY_MS = 86_400_000;
const CONCURRENCY = 16;
const OSV_BATCH = 500;
const OSV_MAX_PAGES = 50;
const MAX_BUFFER = 64 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 120_000;

function read_refresh() {
  const names = (process.env.IN_REFRESH ?? "").split(/[\s,]+/).filter(Boolean);
  const invalid = names.find((name) => !NAME_PATTERN.test(name));
  if (invalid)
    throw new Error(`refresh: niepoprawna nazwa ${JSON.stringify(invalid)}`);
  return names;
}

function parse_pin(token) {
  const match = PIN_PATTERN.exec(token);
  if (!match)
    throw new Error(`pins: niepoprawny token ${JSON.stringify(token)}`);
  const { selector, name, version } = match.groups;
  return { selector, name, version };
}

function read_pins() {
  const tokens = (process.env.IN_PINS ?? "").split(/[\s,]+/).filter(Boolean);
  const pins = tokens.map(parse_pin);
  const { pnpm } = JSON.parse(readFileSync(ROOT_MANIFEST, "utf8"));
  const taken = new Set(Object.keys(pnpm?.overrides ?? {}));
  for (const { selector } of pins) {
    if (taken.has(selector))
      throw new Error(
        `pins: selektor ${selector} powtorzony albo juz obecny w pnpm.overrides`,
      );
    taken.add(selector);
  }
  return pins;
}

function read_manifests() {
  return globSync(MANIFESTS)
    .sort()
    .map((path) => `${path}\n${readFileSync(path, "utf8")}`)
    .join("\n");
}

function run_pnpm(args) {
  execFileSync("pnpm", [...args, "--lockfile-only", "--ignore-scripts"], {
    stdio: "inherit",
  });
}

function install_with_overrides(pins) {
  const original = readFileSync(ROOT_MANIFEST);
  const manifest = JSON.parse(original.toString("utf8"));
  const overrides = { ...manifest.pnpm?.overrides };
  for (const { selector, version } of pins) overrides[selector] = version;
  const pinned = { ...manifest, pnpm: { ...manifest.pnpm, overrides } };
  try {
    writeFileSync(ROOT_MANIFEST, `${JSON.stringify(pinned, null, 2)}\n`);
    run_pnpm(["install", "--no-frozen-lockfile"]);
  } finally {
    writeFileSync(ROOT_MANIFEST, original);
  }
}

function apply_pins(pins) {
  install_with_overrides(pins);
  // Usuwa z locka sekcje overrides; pnpm zostawia wersje z locka, gdy mieszcza sie w zakresie rodzica.
  run_pnpm(["install", "--no-frozen-lockfile"]);
  run_pnpm(["install", "--frozen-lockfile"]);
}

function update_lock(refresh, pins) {
  const has_patch = process.env.HAS_PATCH === "true";
  if (!has_patch && refresh.length === 0 && pins.length === 0) {
    run_pnpm(["install", "--frozen-lockfile"]);
    execFileSync("git", ["diff", "--exit-code", "--stat", "--", LOCKFILE], {
      stdio: "inherit",
    });
    return;
  }

  const manifests = read_manifests();
  run_pnpm(["install", "--no-frozen-lockfile"]);
  if (refresh.length > 0) {
    run_pnpm(["-r", "update", ...refresh, "--depth", "Infinity", "--no-save"]);
  }
  if (pins.length > 0) apply_pins(pins);
  if (read_manifests() !== manifests) {
    throw new Error(
      "aktualizacja locka zmienila package.json, a miala zmienic tylko lockfile",
    );
  }
}

async function load_keys() {
  const { keys } = await fetch_json(`${REGISTRY}-/npm/v1/keys`);
  return new Map(
    keys.map(({ keyid, key, expires }) => {
      const der = Buffer.from(key, "base64");
      const public_key = createPublicKey({
        key: der,
        format: "der",
        type: "spki",
      });
      return [
        keyid,
        { public_key, expires: expires ? Date.parse(expires) : Infinity },
      ];
    }),
  );
}

function has_valid_signature({ id, dist, keys, published }) {
  const message = Buffer.from(`${id}:${dist.integrity}`);
  return (dist.signatures ?? []).some(({ keyid, sig }) => {
    const key = keys.get(keyid);
    if (!key || (published && published >= key.expires)) return false;
    return verify_signature(
      "sha256",
      message,
      key.public_key,
      Buffer.from(sig, "base64"),
    );
  });
}

async function check_locked([id, resolution], keys) {
  const source = source_problem(resolution);
  if (source) return [`${id}: ${source}`];
  const { name, version } = split_id(id);
  try {
    const { dist } = await fetch_json(package_url(name, version));
    const problems = [];
    if (dist.integrity !== lock_integrity(resolution))
      problems.push("integrity inne niz w rejestrze");
    if (!dist.tarball.startsWith(REGISTRY))
      problems.push("tarball spoza rejestru");
    if (!has_valid_signature({ id, dist, keys }))
      problems.push("brak poprawnego podpisu rejestru");
    return problems.map((problem) => `${id}: ${problem}`);
  } catch (error) {
    return [`${id}: sprawdzenie nieudane: ${error.message}`];
  }
}

async function osv_ids(ids) {
  const found = new Map();
  for (let start = 0; start < ids.length; start += OSV_BATCH) {
    let pending = ids.slice(start, start + OSV_BATCH).map((id) => ({ id }));
    for (let page = 1; pending.length > 0; page += 1) {
      if (page > OSV_MAX_PAGES)
        throw new Error(`OSV: ponad ${OSV_MAX_PAGES} stron odpowiedzi`);
      const queries = pending.map(({ id, page_token }) => {
        const { name, version } = split_id(id);
        return { version, package: { name, ecosystem: "npm" }, page_token };
      });
      const { results } = await post_json("https://api.osv.dev/v1/querybatch", {
        queries,
      });
      if (results?.length !== pending.length)
        throw new Error("OSV: niepelna odpowiedz");

      const next_pages = [];
      results.forEach(({ vulns, next_page_token }, index) => {
        const { id } = pending[index];
        if (vulns) {
          const vuln_ids = vulns.map((vuln) => vuln.id);
          found.set(id, [...(found.get(id) ?? []), ...vuln_ids]);
        }
        if (next_page_token)
          next_pages.push({ id, page_token: next_page_token });
      });
      pending = next_pages;
    }
  }
  return found;
}

// Czyta tresc attestation; podpisu sigstore nie weryfikuje, bo Node nie ma do tego narzedzia.
async function describe_attestation(dist, problems) {
  if (!dist.attestations) return "nie";
  const { attestations } = await fetch_json(dist.attestations.url);
  const provenance = attestations.find(({ predicateType }) =>
    predicateType.includes("slsa.dev"),
  );
  if (!provenance) return "tak, bez provenance";

  const payload = provenance.bundle.dsseEnvelope.payload;
  const { subject, predicate } = JSON.parse(
    Buffer.from(payload, "base64").toString("utf8"),
  );
  const digest = Buffer.from(
    dist.integrity.replace("sha512-", ""),
    "base64",
  ).toString("hex");
  if (!subject.some((entry) => entry.digest.sha512 === digest)) {
    problems.push("attestation dotyczy innego tarballa");
  }

  const build = predicate.buildDefinition;
  const config = predicate.invocation?.configSource;
  const repository =
    build?.externalParameters?.workflow?.repository ??
    config?.uri ??
    "repo nieznane";
  const commit =
    build?.resolvedDependencies?.[0]?.digest?.gitCommit ??
    config?.digest?.sha1 ??
    "";
  return `${repository.replace("https://github.com/", "")} ${commit.slice(0, 10)}`.trim();
}

async function inspect_new({ id, direct, old_versions, vulns, keys }) {
  const { name, version } = split_id(id);
  const problems = [];
  const notes = [];
  const base = {
    id,
    kind: direct ? "bezposrednia" : "przechodnia",
    previous: old_versions,
  };
  try {
    const packument = await fetch_json(package_url(name));
    const manifest = packument.versions[version];
    const published = packument.time[version];
    const age_days = (Date.now() - Date.parse(published)) / DAY_MS;
    const publisher = manifest._npmUser?.name ?? "brak";
    const previous_publishers = old_versions
      .map((old_version) => packument.versions[old_version]?._npmUser?.name)
      .filter(Boolean);
    const scripts = INSTALL_SCRIPTS.filter(
      (script) => manifest.scripts?.[script],
    );
    if (manifest.gypfile) scripts.push("node-gyp");

    if (!(age_days >= MIN_AGE_DAYS))
      problems.push(`mlodsza niz ${MIN_AGE_DAYS} dni`);
    else if (age_days < RECHECK_AGE_DAYS) notes.push("wiek 3-6 dni (W2)");
    if (
      !has_valid_signature({
        id,
        dist: manifest.dist,
        keys,
        published: Date.parse(published),
      })
    ) {
      problems.push("brak poprawnego podpisu rejestru");
    }
    if (
      previous_publishers.length > 0 &&
      !previous_publishers.includes(publisher)
    ) {
      notes.push(
        `publikujacy wczesniej: ${[...new Set(previous_publishers)].join(", ")}`,
      );
    }
    if (vulns.length > 0) notes.push(`OSV: ${vulns.join(" ")}`);
    if (manifest.deprecated) notes.push(`deprecated: ${manifest.deprecated}`);

    const attestation = await describe_attestation(manifest.dist, problems);
    const git_head = manifest.gitHead ?? "brak";
    const age = Math.floor(age_days);
    return {
      ...base,
      published,
      age,
      publisher,
      git_head,
      attestation,
      scripts,
      problems,
      notes,
    };
  } catch (error) {
    problems.push(`sprawdzenie nieudane: ${error.message}`);
    return { ...base, scripts: [], problems, notes };
  }
}

function direct_names() {
  const manifests = globSync(MANIFESTS).map((path) =>
    JSON.parse(readFileSync(path, "utf8")),
  );
  return new Set(
    manifests.flatMap((manifest) =>
      DEPENDENCY_FIELDS.flatMap((field) => Object.keys(manifest[field] ?? {})),
    ),
  );
}

function group_versions(lock) {
  const versions = new Map();
  for (const id of lock.keys()) {
    const { name, version } = split_id(id);
    versions.set(name, [...(versions.get(name) ?? []), version]);
  }
  return versions;
}

// Checkout ma glebokosc 1, wiec commit sprzed pushu trzeba dociagnac; repo jest publiczne.
function fetch_commit(sha) {
  if (!/^[0-9a-f]{40}$/.test(sha) || /^0+$/.test(sha))
    throw new Error(`push bez poprzedniego commita (${sha || "pusty"})`);
  execFileSync(
    "git",
    ["fetch", "--quiet", "--no-tags", "--depth=1", "origin", sha],
    {
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
      timeout: FETCH_TIMEOUT_MS,
    },
  );
}

function read_base() {
  const is_push = process.env.GITHUB_EVENT_NAME === "push";
  const ref = is_push ? (process.env.BASE_SHA ?? "") : "HEAD";
  try {
    if (is_push) fetch_commit(ref);
    const text = execFileSync("git", ["show", `${ref}:${LOCKFILE}`], {
      encoding: "utf8",
      maxBuffer: MAX_BUFFER,
    });
    return { ref, lock: parse_lock(text) };
  } catch (error) {
    if (!is_push) throw error;
    return { ref, lock: null, reason: error.message };
  }
}

function report_new(packages, base_ref) {
  if (packages.length === 0) {
    detail(`\nBrak paczek nowych lub zmienionych wzgledem ${base_ref}.`);
    return;
  }
  const header = [
    "Paczka",
    "Rodzaj",
    "Wczesniej",
    "Publikacja",
    "Publikujacy",
    "gitHead",
    "Attestation",
    "Skrypty",
    "Wynik",
  ];
  const rows = packages.map((entry) => [
    entry.id,
    entry.kind,
    entry.previous.join(", ") || "nowa nazwa",
    entry.published ? `${entry.published} (${entry.age} dni)` : "brak",
    entry.publisher ?? "brak",
    entry.git_head?.slice(0, 10) ?? "brak",
    entry.attestation ?? "brak",
    entry.scripts.join(", ") || "brak",
    [
      ...entry.problems.map((problem) => `FAIL ${problem}`),
      ...entry.notes,
    ].join("; ") || "OK",
  ]);
  detail(
    `\n### Paczki nowe i zmienione wzgledem ${base_ref}: ${packages.length}\n`,
  );
  detail(table(header, rows));
  attach("nowe-paczki.json", `${JSON.stringify(packages, null, 2)}\n`);
}

function report_problems(check, problems, note) {
  record({ check, status: problems.length > 0 ? "FAIL" : "PASS", note });
  if (problems.length > 0) {
    detail(`\n### ${check}: problemy\n`);
    detail(problems.map((problem) => `- ${clean(problem)}`).join("\n"));
  }
}

async function verify_lock(refresh, pins) {
  const lock = parse_lock(readFileSync(LOCKFILE, "utf8"));
  const base = read_base();
  const versions = group_versions(lock);
  const old_versions = group_versions(base.lock ?? new Map());
  const keys = await load_keys();

  const config_problems = [];
  if (lock.size === 0) config_problems.push("brak wpisow w sekcji packages");
  if (
    existsSync(".npmrc") &&
    /registry/i.test(readFileSync(".npmrc", "utf8"))
  ) {
    config_problems.push(".npmrc zmienia rejestr paczek");
  }
  const unchanged = [];
  for (const name of refresh) {
    const before = old_versions.get(name)?.join(", ");
    const after = versions.get(name)?.join(", ");
    detail(`- refresh ${name}: ${before ?? "brak"} -> ${after ?? "brak"}`);
    if (!after) config_problems.push(`refresh: ${name} nie wystepuje w locku`);
    else if (after === before) unchanged.push(name);
  }
  if (unchanged.length > 0) {
    record({
      check: "refresh bez zmiany wersji",
      status: "UWAGA",
      note: unchanged.join(", "),
    });
  }
  for (const { selector, name, version } of pins) {
    const before = old_versions.get(name)?.join(", ") ?? "brak";
    const after = versions.get(name)?.join(", ") ?? "brak";
    detail(`- pin ${selector}=${version}: ${before} -> ${after}`);
    if (!lock.has(`${name}@${version}`))
      config_problems.push(
        `pin ${selector}: ${name}@${version} nie wystepuje w koncowym locku`,
      );
  }

  const checked = await map_limit([...lock], CONCURRENCY, (entry) =>
    check_locked(entry, keys),
  );
  report_problems(
    "lock: integrity, zrodlo, podpisy",
    [...config_problems, ...checked.flat()],
    `${lock.size} paczek, poprzednio ${base.lock?.size ?? "brak danych"}`,
  );

  const vulns = await osv_ids([...lock.keys()]);
  const malicious = [...vulns].flatMap(([id, ids]) =>
    ids
      .filter((vuln) => vuln.startsWith("MAL-"))
      .map((vuln) => `${id}: ${vuln}`),
  );
  report_problems(
    "lock: OSV",
    malicious,
    `wpisy MAL-: ${malicious.length}, paczki z innymi wpisami: ${vulns.size} (wage ocenia audyt)`,
  );

  const new_check = "nowe paczki: wiek, podpis, attestation";
  if (!base.lock) {
    record({
      check: new_check,
      status: "FAIL",
      note: `nie sprawdzono, brak locka sprzed pushu: ${base.reason}`,
    });
    return;
  }

  const names = direct_names();
  const added = [...lock.keys()].filter((id) => !base.lock.has(id));
  const packages = await map_limit(added, CONCURRENCY / 2, (id) => {
    const { name } = split_id(id);
    return inspect_new({
      id,
      direct: names.has(name),
      old_versions: old_versions.get(name) ?? [],
      vulns: vulns.get(id) ?? [],
      keys,
    });
  });
  report_new(packages, base.ref);
  const with_scripts = packages.filter(
    ({ scripts }) => scripts.length > 0,
  ).length;
  report_problems(
    new_check,
    packages.flatMap(({ id, problems }) =>
      problems.map((problem) => `${id}: ${problem}`),
    ),
    `${packages.length} nowych lub zmienionych, ze skryptami instalacyjnymi ${with_scripts}`,
  );
}

const command = process.argv[2];
if (command === "update") {
  update_lock(read_refresh(), read_pins());
} else if (command === "verify") {
  await verify_lock(read_refresh(), read_pins()).catch((error) => {
    record({
      check: "weryfikacja locka",
      status: "FAIL",
      note: `przerwana: ${error.message}`,
    });
  });
} else {
  throw new Error("uzycie: deps.mjs update|verify");
}
