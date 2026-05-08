#!/bin/bash
rm -rf node_modules package-lock.json bun.lockb
npm install -D vite@4.5.5 @vitejs/plugin-react-swc@3.5.0 --legacy-peer-deps
npm uninstall lovable-tagger
npm install --legacy-peer-deps
npm run dev


# vitest.config.ts
# import { defineConfig } from "vite";
# import react from "@vitejs/plugin-react-swc";
# import path from "path";

# export default defineConfig({
#   server: { host: "::", port: 8080, hmr: { overlay: false } },
#   plugins: [react()],
#   resolve: {
#     alias: { "@": path.resolve(__dirname, "./src") },
#     dedupe: ["react", "react-dom", "react/jsx-runtime", "react/jsx-dev-runtime", "@tanstack/react-query", "@tanstack/query-core"],
#   },
# });
 