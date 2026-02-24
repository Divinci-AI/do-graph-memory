import { defineConfig } from "tsup";

export default defineConfig({
  entry: {
    "index": "src/index.ts",
    "core/index": "src/core/index.ts",
    "skill-registry/index": "src/skill-registry/index.ts",
    "adapters/index": "src/adapters/index.ts",
    "adapters/durable-object": "src/adapters/durable-object.ts",
    "adapters/better-sqlite3": "src/adapters/better-sqlite3.ts",
  },
  format: ["esm"],
  dts: true,
  clean: true,
  sourcemap: true,
  splitting: true,
  outDir: "dist",
  target: "es2022",
  external: ["better-sqlite3", "@cloudflare/workers-types"],
});
