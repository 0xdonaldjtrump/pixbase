import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// relative base so the build works on GitHub Pages under /pixbase/
export default defineConfig({
  base: "./",
  plugins: [react()],
  build: { chunkSizeWarningLimit: 2000 },
});
