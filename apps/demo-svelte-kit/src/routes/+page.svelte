<script lang="ts">
  import { browser } from "$app/env";
  import { HiveProvider } from "@hiveio/honeycomb-svelte";
  import StatusDisplay from "#lib/StatusDisplay.svelte";
  import { healthCheckerServices } from "#lib/health-checker-config.ts";
</script>

{#if browser}
  <HiveProvider {healthCheckerServices}>
    <StatusDisplay />
  </HiveProvider>
{:else}
  <div class="min-h-screen bg-background"></div>
{/if}
