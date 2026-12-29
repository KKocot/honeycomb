import { defineConfig } from "astro/config";
import vue from "@astrojs/vue";
import tailwindcss from "@tailwindcss/vite";
import { wasmUrlPlugin } from "@hiveio/honeycomb-vue/plugins";

export default defineConfig({
  integrations: [vue()],
  base: "/demo/vue-astro",
  server: {
    port: 3039,
    host: "127.0.0.1",
  },
  vite: {
    plugins: [tailwindcss(), wasmUrlPlugin()],
    build: {
      // Astro builds for "esnext", so Lightning CSS (Vite 8) would drop -webkit-backdrop-filter, needed by Safari below 18
      cssTarget: ["chrome111", "edge111", "firefox114", "safari16.4", "ios16.4"],
    },
  },
});
