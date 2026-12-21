import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import packageJson from "./package.json";

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(packageJson.version) },
  clearScreen: false,
  // Only this computer can reach the development server.
  server: { strictPort: true, host: "localhost", port: 1420 },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: { target: "es2022" },
  // Workers load what they need for a file only when it comes.
  worker: { format: "es" },
  // It looks for its .wasm file beside itself.
  optimizeDeps: { exclude: ["jxl-oxide-wasm"] },
});
