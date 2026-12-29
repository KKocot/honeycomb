import { REGISTRY } from "./registry.mjs";

const DEPENDENCY_GROUPS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
];

/** Mapuje kazde `nazwa@wersja` z sekcji `packages` na surowe pole resolution. */
export function parse_lock(text) {
  const entries = new Map();
  let in_packages = false;
  let id = "";
  for (const line of text.split("\n")) {
    if (/^\S/.test(line)) in_packages = line === "packages:";
    if (!in_packages) continue;
    const header = /^ {2}'?([^' ]+?)'?:$/.exec(line);
    if (header) {
      id = header[1];
      entries.set(id, "");
    }
    const resolution = /^ {4}resolution: \{(.*)\}$/.exec(line);
    if (resolution) entries.set(id, resolution[1]);
  }
  return entries;
}

export function split_id(id) {
  const at = id.lastIndexOf("@");
  return { name: id.slice(0, at), version: id.slice(at + 1) };
}

export function lock_integrity(resolution) {
  return (
    /(?:^|, )integrity: (sha512-[A-Za-z0-9+/=]+)(?:,|$)/.exec(
      resolution ?? "",
    )?.[1] ?? ""
  );
}

/** pnpm pomija `tarball`, gdy paczka pochodzi ze skonfigurowanego rejestru. */
export function source_problem(resolution) {
  if (lock_integrity(resolution) === "") return "brak integrity sha512";
  const tarball = /(?:^|, )tarball: '?([^,']+)/.exec(resolution);
  if (tarball && !tarball[1].startsWith(REGISTRY))
    return `tarball spoza rejestru: ${tarball[1]}`;
  return "";
}

// Alias npm ma w wartosci pelne `nazwa@wersja`, zwykla zaleznosc sama wersje z peerami w nawiasach.
function snapshot_key(name, value) {
  return /^@?[^@(]+@/.test(value) ? value : `${name}@${value}`;
}

function parse_edges(text) {
  const importers = new Map();
  const snapshots = new Map();
  let nodes = null;
  let edges = [];
  let group = "";
  let dependency = "";
  for (const line of text.split("\n")) {
    if (/^\S/.test(line)) {
      nodes =
        { "importers:": importers, "snapshots:": snapshots }[line] ?? null;
      continue;
    }
    const match = /^( +)(?:'([^']+)'|(.+?)):(?: (.+))?$/.exec(line);
    if (!nodes || !match) continue;
    const indent = match[1].length;
    const key = match[2] ?? match[3];
    const value = (match[4] ?? "").replace(/^'|'$/g, "");

    if (indent === 2) {
      edges = [];
      group = "";
      nodes.set(key, edges);
    } else if (indent === 4) {
      group = key;
    } else if (!DEPENDENCY_GROUPS.includes(group)) {
      continue;
    } else if (indent === 6) {
      dependency = key;
      if (nodes === snapshots) edges.push(snapshot_key(key, value));
    } else if (
      indent === 8 &&
      key === "version" &&
      !value.startsWith("link:")
    ) {
      edges.push(snapshot_key(dependency, value));
    }
  }
  return { importers, snapshots };
}

/** Najkrotsza sciezka od workspace do kazdej paczki, klucz `nazwa@wersja` bez peerow. */
export function dependency_paths(text) {
  const { importers, snapshots } = parse_edges(text);
  const strip_peers = (key) => key.split("(")[0];
  const paths = new Map();
  const seen = new Set();
  const queue = [...importers].flatMap(([importer, keys]) =>
    keys.map((key) => ({ key, path: [importer === "." ? "root" : importer] })),
  );
  for (const { key, path } of queue) {
    if (seen.has(key)) continue;
    seen.add(key);
    const id = strip_peers(key);
    const full_path = [...path, id];
    if (!paths.has(id)) paths.set(id, full_path.join(" > "));
    for (const child of snapshots.get(key) ?? [])
      queue.push({ key: child, path: full_path });
  }
  return paths;
}
