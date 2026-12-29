import { defineConfig } from "astro/config";
import solidJs from "@astrojs/solid-js";
import { wasmUrlPlugin } from "@hiveio/honeycomb-solid/plugins";

export default defineConfig({
  integrations: [solidJs()],
  base: "/demo/solid-astro",
  server: {
    port: 3038,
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
