import { spawnSync } from "node:child_process";
import { existsSync, globSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { attach, detail, log_block, record, table } from "./record.mjs";
import {
  WORKSPACES,
  has_dependency,
  read_manifest,
  workspace_drift,
} from "./workspaces.mjs";

const MAX_BUFFER = 64 * 1024 * 1024;
const STEP_TIMEOUT_MS = 10 * 60_000;

function run(command, args, cwd = ".") {
  console.log(`\n$ ${command} ${args.join(" ")} (${cwd})`);
  const started = Date.now();
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: MAX_BUFFER,
    timeout: STEP_TIMEOUT_MS,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stdout = result.stdout ?? "";
  const output = [stdout, result.stderr, result.error?.message]
    .filter(Boolean)
    .join("\n");
  console.log(output);
  return {
    ok: result.status === 0,
    code: result.status ?? result.signal ?? "brak",
    seconds: Math.round((Date.now() - started) / 1000),
    stdout,
    output,
  };
}

function run_step({
  check,
  dir,
  command,
  args,
  note = "",
  failed_status = "FAIL",
}) {
  const { ok, code, seconds, output } = run(command, args, dir);
  const status = ok ? "PASS" : failed_status;
  const full_note = [ok ? "" : `kod ${code}`, note].filter(Boolean).join("; ");
  record({ check, target: dir, status, seconds, note: full_note });
  if (!ok) log_block(`${check}: ${dir}`, output);
}

function read_build_tasks() {
  const [summary] = globSync(".turbo/runs/*.json").sort().slice(-1);
  if (!summary) return new Map();
  const { tasks } = JSON.parse(readFileSync(summary, "utf8"));
  return new Map(tasks.map((task) => [task.taskId, task.execution]));
}

function build() {
  for (const problem of workspace_drift()) {
    record({ check: "lista workspace", status: "FAIL", note: problem });
  }

  const flags = [
    "--concurrency=2",
    "--continue=dependencies-successful",
    "--summarize",
  ];
  const { status } = spawnSync(
    "pnpm",
    ["exec", "turbo", "run", "build", ...flags, "--env-mode=loose"],
    { stdio: ["ignore", "inherit", "inherit"] },
  );
  const tasks = read_build_tasks();

  for (const { dir } of WORKSPACES) {
    const execution = tasks.get(`${read_manifest(dir).name}#build`);
    if (!execution?.endTime) {
      record({
        check: "build",
        target: dir,
        status: "FAIL",
        note: "nie uruchomiony (padla zaleznosc albo turbo)",
      });
      continue;
    }
    const ok = execution.exitCode === 0;
    const seconds = Math.round(
      (execution.endTime - execution.startTime) / 1000,
    );
    const note = ok ? "" : `kod ${execution.exitCode}`;
    record({
      check: "build",
      target: dir,
      status: ok ? "PASS" : "FAIL",
      seconds,
      note,
    });
    const log = join(dir, ".turbo", "turbo-build.log");
    if (!ok && existsSync(log))
      log_block(`build: ${dir}`, readFileSync(log, "utf8"));
  }
  if (status !== 0) process.exitCode = 1;
}

function typecheck() {
  for (const { dir, prepare, script, tools = [] } of WORKSPACES) {
    const manifest = read_manifest(dir);
    if (prepare) {
      run_step({
        check: "przygotowanie",
        dir,
        command: "pnpm",
        args: ["exec", ...prepare],
        note: prepare.join(" "),
      });
    }

    const own_script =
      script ??
      ["typecheck", "type-check"].find((name) => manifest.scripts?.[name]);
    if (own_script) {
      run_step({
        check: "typecheck",
        dir,
        command: "pnpm",
        args: ["run", own_script],
        note: `skrypt ${own_script}`,
      });
      continue;
    }

    const tool = tools.find(({ needs }) => has_dependency(manifest, needs));
    if (!tool) {
      const missing = tools.map(({ needs }) => needs).join(", ");
      record({
        check: "typecheck",
        target: dir,
        status: "BRAK",
        note: `brak typecheck: bez skryptu i bez ${missing}`,
      });
      continue;
    }
    // Projekt nie deklaruje tego sprawdzenia, wiec blad jest informacja, a nie blokada.
    run_step({
      check: "typecheck",
      dir,
      command: "pnpm",
      args: ["exec", ...tool.run],
      note: ["bez skryptu w projekcie", tool.run.join(" "), tool.note]
        .filter(Boolean)
        .join("; "),
      failed_status: "UWAGA",
    });
  }
}

function lint() {
  for (const { dir } of WORKSPACES) {
    const manifest = read_manifest(dir);
    if (!manifest.scripts?.lint) {
      record({
        check: "lint",
        target: dir,
        status: "BRAK",
        note: "brak skryptu lint",
      });
    } else if (!has_dependency(manifest, "eslint")) {
      // `next lint` bez eslint pyta o konfiguracje i sam doinstalowuje paczki spoza locka.
      record({
        check: "lint",
        target: dir,
        status: "BRAK",
        note: `skrypt "${manifest.scripts.lint}", ale eslint nie jest zaleznoscia`,
      });
    } else {
      run_step({ check: "lint", dir, command: "pnpm", args: ["run", "lint"] });
    }
  }
}

function test() {
  for (const { dir } of WORKSPACES.filter((workspace) => workspace.test)) {
    run_step({ check: "vitest", dir, command: "pnpm", args: ["run", "test"] });
  }
}

function entry_files(value) {
  if (typeof value === "string") return [value.replace(/^\.\//, "")];
  return Object.values(value ?? {}).flatMap(entry_files);
}

function parse_pack(stdout) {
  const parsed = JSON.parse(stdout);
  if (Array.isArray(parsed)) return parsed[0];
  return parsed.files ? parsed : Object.values(parsed)[0];
}

function pack() {
  const rows = [];
  for (const { dir } of WORKSPACES.filter((workspace) => workspace.pack)) {
    const args = [
      "pack",
      `./${dir}`,
      "--dry-run",
      "--json",
      "--ignore-scripts",
    ];
    const { ok, code, seconds, stdout, output } = run("npm", args);
    if (!ok) {
      record({
        check: "npm pack",
        target: dir,
        status: "FAIL",
        seconds,
        note: `kod ${code}`,
      });
      log_block(`npm pack: ${dir}`, output);
      continue;
    }

    const manifest = read_manifest(dir);
    const { version, size, unpackedSize, files } = parse_pack(stdout);
    const paths = new Set(files.map(({ path }) => path));
    const { exports, main, module, types, svelte } = manifest;
    const entries = new Set(
      entry_files({ exports, main, module, types, svelte }),
    );
    const missing = [...entries].filter((path) => !paths.has(path));
    const maps = files.filter(({ path }) => path.endsWith(".map")).length;
    const kilobytes = (bytes) => `${(bytes / 1024).toFixed(1)} kB`;

    rows.push([
      manifest.name,
      version,
      kilobytes(size),
      kilobytes(unpackedSize),
      files.length,
      maps,
      missing.join(", ") || "brak",
    ]);
    attach(
      `pack-${basename(dir)}.txt`,
      `${files.map(({ path, size: bytes }) => `${bytes}\t${path}`).join("\n")}\n`,
    );
    record({
      check: "npm pack",
      target: dir,
      status: missing.length > 0 ? "FAIL" : "PASS",
      seconds,
      note:
        missing.length > 0
          ? `brak plikow z exports: ${missing.join(", ")}`
          : `${kilobytes(size)}, ${files.length} plikow`,
    });
  }
  detail("\n### Zawartosc paczek (npm pack --dry-run)\n");
  detail(
    table(
      [
        "Paczka",
        "Wersja",
        "Tarball",
        "Rozpakowana",
        "Pliki",
        "Mapy",
        "Brakujace z exports",
      ],
      rows,
    ),
  );
}

const STEPS = { build, typecheck, lint, test, pack };
const step = STEPS[process.argv[2]];
if (!step)
  throw new Error(`uzycie: quality.mjs ${Object.keys(STEPS).join("|")}`);
step();
