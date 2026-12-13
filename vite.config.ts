import { defineConfig } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { cloudflare } from "@cloudflare/vite-plugin";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Σημείωση: `server: { preset: "cloudflare_module" }` top-level στο vite
// config ΔΕΝ υπάρχει ως επιλογή — ούτε στο vite (όπου `server` είναι μόνο οι
// ρυθμίσεις dev-server, π.χ. host/port/proxy) ούτε στο TanStack Start plugin
// της τρέχουσας έκδοσης. Ο παλιός κώδικας έγραφε ένα no-op key που ποτέ δεν
// στόχευε πραγματικά Cloudflare Workers — το build απλώς έβγαινε με το
// προεπιλεγμένο (node) target. Ο επίσημος τρόπος να στοχεύσει το build
// πραγματικά Cloudflare Workers είναι το @cloudflare/vite-plugin (βλ.
// wrangler.jsonc για το compatibility_flags: ["nodejs_compat"], απαραίτητο
// ώστε Node.js APIs να μη σκάνε σε runtime μέσα στο Worker).
export default defineConfig({
  plugins: [
    cloudflare({ viteEnvironment: { name: "ssr" } }),
    tsConfigPaths({ projects: ["./tsconfig.json"] }),
    tailwindcss(),
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    tanstackStart({ srcDirectory: "src", server: { entry: "server" } }),
    viteReact(),
  ],
});
