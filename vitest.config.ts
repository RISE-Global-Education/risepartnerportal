import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Lets tests import with the same "@/..." alias the app uses (see tsconfig.json).
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
});
