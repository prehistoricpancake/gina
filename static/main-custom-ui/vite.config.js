import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "path";

export default defineConfig({
  plugins: [react()],
  base: "./",
  build: {
    outDir: "build",
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        "entry": resolve(__dirname, "gina-home.html"),
        "entry-2": resolve(__dirname, "gina-home-confluence.html"),
      },
    },
  },
});
