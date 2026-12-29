import { defineConfig } from "astro/config";
import svelte from "@astrojs/svelte";
import { wasmUrlPlugin } from "@hiveio/honeycomb-svelte/plugins";

export default defineConfig({
  integrations: [svelte()],
  base: "/demo/svelte-astro",
  server: {
    port: 3043,
    host: "127.0.0.1",
  },
  vite: {
    plugins: [wasmUrlPlugin()],
    build: {
      // Astro builds for "esnext", so Lightning CSS (Vite 8) would drop -webkit-backdrop-filter, needed by Safari below 18
      cssTarget: ["chrome111", "edge111", "firefox114", "safari16.4", "ios16.4"],
    },
  },
});
