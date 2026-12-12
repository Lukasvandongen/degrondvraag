import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Keep the database client cached across UI-only releases.
        manualChunks(id) {
          if (id.includes("/node_modules/@firebase/firestore/"))
            return "firestore";
          if (id.includes("/node_modules/@firebase/auth/")) return "auth";
        },
      },
    },
  },
});
