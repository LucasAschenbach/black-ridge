import { api } from "./bot-lab/api.js";
import { productionAssets } from "./tools/production-assets.mjs";
// Keep training inputs and credentials out of both dev servers.
export default ({ mode, command }) => ({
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
