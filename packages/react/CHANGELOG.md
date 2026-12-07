# @hiveio/honeycomb-react

## 1.1.1

### Patch Changes

- Fix embed marker injection in the content renderer: embed placeholders now use a per-document random token, so post content can no longer forge markers.

  svelte: bundle the private workspace core and renderer modules into the package (`dist/_vendor`). Previously the published build imported unpublished `@kkocot/honeycomb-*` packages, which could not be resolved by consumers.

## 0.7.0

### Minor Changes

- f03b69f: Add HealthCheckerComponent and HealthCheckerService for monitoring Hive API endpoint health with multi-instance support, Radix Dialog UI, and localStorage persistence for custom providers.

### Patch Changes

- f729521: Add wasmUrlPlugin export for SSR frameworks (Astro, SolidStart, Remix). Import from `@hiveio/honeycomb-<framework>/plugins`. Also adds tailwindcss as optional peer dependency.
