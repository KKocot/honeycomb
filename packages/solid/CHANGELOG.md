# @hiveio/honeycomb-solid

## 1.1.1

### Patch Changes

- Fix embed marker injection in the content renderer: embed placeholders now use a per-document random token, so post content can no longer forge markers.

  svelte: bundle the private workspace core and renderer modules into the package (`dist/_vendor`). Previously the published build imported unpublished `@kkocot/honeycomb-*` packages, which could not be resolved by consumers.

## 0.7.0

### Minor Changes

- Initial public release of @hiveio/honeycomb-solid
