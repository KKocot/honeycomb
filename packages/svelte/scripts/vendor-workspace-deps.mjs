// svelte-package emits separate files and cannot bundle private workspace packages
// (unlike tsup noExternal in react/vue/solid), so their dist is copied into dist/_vendor.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const script_dir = path.dirname(fileURLToPath(import.meta.url));
const package_dir = path.resolve(script_dir, "..");
const dist_dir = path.join(package_dir, "dist");
const vendor_dir = path.join(dist_dir, "_vendor");

const VENDORED = [
  { specifier: "@kkocot/honeycomb-core", name: "core" },
  { specifier: "@kkocot/honeycomb-renderer", name: "renderer" },
];
const VENDORED_FILES = ["index.js", "index.d.ts"];
const REWRITE_EXTENSIONS = [".js", ".svelte", ".d.ts"];

function fail(message) {
  console.error(`[vendor-workspace-deps] ${message}`);
  process.exit(1);
}

function source_dir(name) {
  return path.resolve(package_dir, "..", name, "dist");
}

function strip_source_map(code) {
  return code.replace(/^\/\/# sourceMappingURL=.*$\n?/gm, "");
}

function list_files(dir) {
  const result = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) result.push(...list_files(full));
    else if (REWRITE_EXTENSIONS.some((ext) => entry.name.endsWith(ext)))
      result.push(full);
  }
  return result;
}

function relative_specifier(from_file, name) {
  const target = path.join(vendor_dir, name, "index.js");
  const relative = path
    .relative(path.dirname(from_file), target)
    .split(path.sep)
    .join("/");
  return relative.startsWith(".") ? relative : `./${relative}`;
}

function escape_regexp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

if (!fs.existsSync(dist_dir))
  fail(`missing ${dist_dir} — run svelte-package first`);

const missing = VENDORED.flatMap(({ name }) =>
  VENDORED_FILES.map((file) => path.join(source_dir(name), file)).filter(
    (file) => !fs.existsSync(file),
  ),
);
if (missing.length > 0) {
  fail(
    `missing workspace build output (build core/renderer first):\n  ${missing.join("\n  ")}`,
  );
}

fs.rmSync(vendor_dir, { recursive: true, force: true });
for (const { name } of VENDORED) {
  const target_dir = path.join(vendor_dir, name);
  fs.mkdirSync(target_dir, { recursive: true });
  for (const file of VENDORED_FILES) {
    const code = fs.readFileSync(path.join(source_dir(name), file), "utf8");
    fs.writeFileSync(
      path.join(target_dir, file),
      file.endsWith(".js") ? strip_source_map(code) : code,
    );
  }
}

let rewritten_files = 0;
for (const file of list_files(dist_dir)) {
  const original = fs.readFileSync(file, "utf8");
  let code = original;
  for (const { specifier, name } of VENDORED) {
    const pattern = new RegExp(`(["'])${escape_regexp(specifier)}\\1`, "g");
    code = code.replace(
      pattern,
      (_match, quote) => `${quote}${relative_specifier(file, name)}${quote}`,
    );
  }
  if (code !== original) {
    fs.writeFileSync(file, code);
    rewritten_files += 1;
  }
}

const leftovers = list_files(dist_dir).filter((file) =>
  fs.readFileSync(file, "utf8").includes("@kkocot/"),
);
if (leftovers.length > 0) {
  fail(
    `unresolved @kkocot/ references remain:\n  ${leftovers.map((f) => path.relative(package_dir, f)).join("\n  ")}`,
  );
}

console.log(
  `[vendor-workspace-deps] vendored core + renderer, rewrote ${rewritten_files} files`,
);
