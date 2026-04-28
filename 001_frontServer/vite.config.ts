import path from "node:path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => {
  // This repo keeps shared env in the repo root (.env.default / .env).
  const repoRoot = path.resolve(__dirname, "..");
  const env = loadEnv(mode, repoRoot, "");

  const frontendPort = Number(env.FRONTEND_PORT || env.VITE_PORT || "3000");
  const backendPort = env.BACKEND_PORT || "8000";
  // BACKEND_HOST is often "0.0.0.0" for binding; browsers should use localhost.
  const backendHost = (env.BACKEND_HOST || "localhost") === "0.0.0.0" ? "localhost" : env.BACKEND_HOST;
  const target = `http://${backendHost || "localhost"}:${backendPort}`;

  return {
    plugins: [react()],
    server: {
      port: frontendPort,
      proxy: {
        "/api": {
          target,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/api/, "")
        }
      }
    }
  };
});
