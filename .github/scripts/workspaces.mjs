import { globSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const TSC = { needs: "typescript", run: ["tsc", "--noEmit"] };
const TSC_WITHOUT_ASTRO = {
  ...TSC,
  note: "bez plikow .astro (brak @astrojs/check)",
};
const ASTRO_CHECK = { needs: "@astrojs/check", run: ["astro", "check"] };
const SVELTE_CHECK = {
  needs: "svelte-check",
  run: ["svelte-check", "--tsconfig", "./tsconfig.json"],
};
const NUXT_TYPECHECK = { needs: "vue-tsc", run: ["nuxt", "typecheck"] };

const ASTRO_SYNC = ["astro", "sync"];

/**
 * build: skrypt `build` kazdego workspace przez turbo.
 * script: typecheck ze skryptu projektu (obowiazkowy).
 * tools: bez skryptu, pierwsze narzedzie obecne w zaleznosciach (informacyjnie), inaczej "brak typecheck".
 * prepare: generowanie typow, ktore normalnie robia skrypty instalacyjne.
 */
export const WORKSPACES = [
  { dir: "apps/docs", tools: [TSC] },
  {
    dir: "apps/demo-react-astro",
    prepare: ASTRO_SYNC,
    tools: [ASTRO_CHECK, TSC_WITHOUT_ASTRO],
  },
  { dir: "apps/demo-react-next", script: "type-check" },
  {
    dir: "apps/demo-react-remix",
    prepare: ["react-router", "typegen"],
    tools: [TSC],
  },
  { dir: "apps/demo-react-vite", tools: [TSC] },
  {
    dir: "apps/demo-solid-astro",
    prepare: ASTRO_SYNC,
    tools: [ASTRO_CHECK, TSC_WITHOUT_ASTRO],
  },
  { dir: "apps/demo-solid-start", tools: [TSC] },
  { dir: "apps/demo-solid-vite", tools: [TSC] },
  {
    dir: "apps/demo-svelte-astro",
    prepare: ASTRO_SYNC,
    tools: [ASTRO_CHECK, SVELTE_CHECK],
  },
  {
    dir: "apps/demo-svelte-kit",
    prepare: ["svelte-kit", "sync"],
    tools: [SVELTE_CHECK],
  },
  { dir: "apps/demo-svelte-vite", tools: [SVELTE_CHECK] },
  { dir: "apps/demo-vue-astro", prepare: ASTRO_SYNC, tools: [ASTRO_CHECK] },
  {
    dir: "apps/demo-vue-nuxt",
    prepare: ["nuxt", "prepare"],
    tools: [NUXT_TYPECHECK],
  },
  {
    dir: "apps/demo-vue-vite",
    tools: [{ needs: "vue-tsc", run: ["vue-tsc", "--noEmit"] }],
  },
  { dir: "packages/core", script: "typecheck", test: true },
  { dir: "packages/react", script: "typecheck", pack: true },
  { dir: "packages/renderer", script: "typecheck", test: true },
  { dir: "packages/solid", script: "typecheck", pack: true },
  { dir: "packages/svelte", script: "typecheck", pack: true },
  { dir: "packages/vue", script: "typecheck", pack: true },
];

export function read_manifest(dir) {
  return JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
}

export function has_dependency(manifest, name) {
  return Boolean(
    manifest.dependencies?.[name] ?? manifest.devDependencies?.[name],
  );
}

/** Workspace obecne w repo, a nieopisane w WORKSPACES, i odwrotnie. */
export function workspace_drift() {
  const actual = globSync([
    "apps/*/package.json",
    "packages/*/package.json",
  ]).map(dirname);
  const listed = WORKSPACES.map(({ dir }) => dir);
  return [
    ...actual
      .filter((dir) => !listed.includes(dir))
      .map((dir) => `${dir}: brak w workspaces.mjs`),
    ...listed
      .filter((dir) => !actual.includes(dir))
      .map((dir) => `${dir}: brak w repo`),
  ];
}
