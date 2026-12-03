import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { lookInbox } from "./tools/inbox.js";

const here = (relative) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss(), lookInbox({ page: here("./tools/new-look.html"), folder: here("../fashion-study/inbox") })],
  resolve: { alias: { "@": here("./src") } },
  build: { chunkSizeWarningLimit: 6000 },
});
