import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

// Generate the allowlist from the actual client bundle, including lazy routes.
export function offlineShell(): Plugin {
  return {
    name: "nova-offline-shell",
    apply: "build",
    applyToEnvironment: env => env.name === "client",
    generateBundle(_, bundle) {
      const assets = Object.keys(bundle).filter(file => /^assets\/.+\.(js|css|woff2?|ttf)$/.test(file))
        .sort().map(file => "/" + file);
      if (!assets.length) this.error("No browser assets for the offline shell");
      assets.push("/nova-shell.html", "/brand/Manrope.ttf", "/brand/nova-180.png", "/brand/prism.svg", "/favicon.ico");
      const worker = readFileSync(new URL("./offline-worker.js", import.meta.url), "utf8");
      const version = createHash("sha256").update(worker + assets.join("\n")).digest("hex").slice(0, 20);
      this.emitFile({ type: "asset", fileName: "nova-sw.js",
        source: worker.replace('"__NOVA_BUILD__"', JSON.stringify(version))
          .replace("/* NOVA_ASSETS */ []", JSON.stringify(assets)) });
    },
  };
}
