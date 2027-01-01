import { defineConfig } from "vite";
import { nitro } from "nitro/vite";
import dyadComponentTagger from "@dyad-sh/react-vite-component-tagger";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { readFileSync } from "node:fs";
import { securityRules } from "./config/security-headers";

export default defineConfig(({ command }) => ({
  server: {
    host: "::",
    port: 8080,
  },
  // Nitro 3 defaults serverDir to false, which skips server/routes entirely.
  plugins: [nitro({
    serverDir: "./server",
    preset: command === "build" ? "vercel" : "node-server",
    // Content-Security-Policy and friends, on the built site only (see config/security-headers.ts).
    routeRules: command === "build" ? securityRules(readFileSync(path.resolve(__dirname, "index.html"), "utf8")) : {},
    // Vercel's image service resizes uploaded pictures and avatars (see src/lib/images.ts), so phones
    // don't decode full-size photos while scrolling. Keep the sizes in step with that file.
    vercel: { config: { images: { sizes: [64, 128, 256, 640, 960, 1280], domains: [], formats: ["image/webp"], minimumCacheTTL: 2678400,
      localPatterns: [{ pathname: "^/api/(?:media|avatars)/[0-9a-f-]+$" }] } } as never },
  }), dyadComponentTagger(), react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
}));
