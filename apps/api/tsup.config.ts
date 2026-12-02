import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/server.ts", "src/worker.ts"],
  format: ["esm"],
  target: "node22",
  platform: "node",
  sourcemap: true,
  clean: true,
  // Bundle our workspace packages from source so the runtime has no TS deps.
  noExternal: [/^@abuja\//],
  // The generated Prisma client is CommonJS. Inlining it into this ESM bundle
  // makes esbuild emit a `require()` shim that throws "Dynamic require of \"fs\"
  // is not supported" the moment the client loads — so the built server could
  // never boot. Keep it external: Node resolves it from node_modules at runtime
  // (see the matching @prisma/client dependency in package.json).
  external: ["@prisma/client"],
});
