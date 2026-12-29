import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

const { RUNNER_TEMP, OUT_KEY } = process.env;
if (!RUNNER_TEMP || !OUT_KEY)
  throw new Error("wymagane zmienne RUNNER_TEMP i OUT_KEY");

const out_dir = join(RUNNER_TEMP, "out");
mkdirSync(out_dir, { recursive: true });

const NOTE_LIMIT = 400;
const LOG_LINES = 80;
const LOG_CHARS = 8000;

export function clean(value) {
  return stripVTControlCharacters(String(value))
    .replace(/\s+/g, " ")
    .replaceAll("|", "/")
    .trim();
}

/** Dopisuje wiersz wyniku: PASS, FAIL (czerwony raport), UWAGA albo BRAK. */
export function record({
  check,
  target = "-",
  status,
  seconds = 0,
  note = "",
}) {
  const cells = [
    check,
    target,
    status,
    seconds,
    clean(note).slice(0, NOTE_LIMIT),
  ];
  appendFileSync(
    join(out_dir, `${OUT_KEY}.tsv`),
    `${cells.map(clean).join("\t")}\n`,
  );
  console.log(`[${status}] ${check} ${target} ${clean(note)}`);
  if (status === "FAIL") process.exitCode = 1;
}

export function detail(text) {
  appendFileSync(join(out_dir, `${OUT_KEY}.md`), `${text}\n`);
}

export function log_block(title, output) {
  const lines = stripVTControlCharacters(output)
    .trimEnd()
    .split("\n")
    .slice(-LOG_LINES);
  detail(
    `\n#### ${title}\n\n~~~~text\n${lines.join("\n").slice(-LOG_CHARS)}\n~~~~`,
  );
}

export function table(header, rows) {
  const line = (cells) => `| ${cells.map(clean).join(" | ")} |`;
  return [line(header), line(header.map(() => "---")), ...rows.map(line)].join(
    "\n",
  );
}

export function attach(name, text) {
  writeFileSync(join(out_dir, `${OUT_KEY}-${name}`), text);
}
