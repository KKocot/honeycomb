import { defineConfig } from "astro/config";
import react from "@astrojs/react";

export default defineConfig({
  integrations: [react()],
  base: "/demo/react-astro",
  server: {
    port: 3035,
    host: "127.0.0.1",
  },
  vite: {
    build: {
      // Astro builds for "esnext", so Lightning CSS (Vite 8) would drop -webkit-backdrop-filter, needed by Safari below 18
      cssTarget: ["chrome111", "edge111", "firefox114", "safari16.4", "ios16.4"],
    },
  },
});
