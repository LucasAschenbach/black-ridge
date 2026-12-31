import { api } from "./bot-lab/api.js";
import { productionAssets } from "./tools/production-assets.mjs";
// Keep training inputs and credentials out of both dev servers.
export default ({ mode, command }) => ({
  // Ignore saved captures and nested release builds during discovery. Serve
  // Three's ESM directly so its add-ons share the same asset URL modifier,
  // even when the lab and the game start with different optimizer caches.
  optimizeDeps: {
    entries: ["index.html", "bot-lab/index.html"],
    exclude: ["three"],
  },
  server: {
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        "**/.bot-lab/**",
        "**/wandb/**",
        "**/.venv/**",
        "**/*.brg",
        "**/*.pt",
      ],
    },
    watch: { ignored: ["**/.bot-lab/**", "**/.venv/**"] },
  },
  plugins: [
    mode === "lab" && { name: "local-bot-lab", configureServer: api },
    command === "build" && productionAssets(),
  ],
});
