import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = path.join(root, "dist/mobile");
const result = await build({
  root,
  configFile: false,
  publicDir: false,
  plugins: [react(), tailwind()],
  resolve: { alias: { "@": path.join(root, "src") } },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    write: false,
    target: ["safari16.4", "chrome111"],
    lib: { entry: path.join(root, "src/mobile/main.tsx"), formats: ["iife"], name: "TikSong" },
  },
});
const outputs = (Array.isArray(result) ? result : [result]).flatMap((bundle) => bundle.output);
const javascript = outputs.find((file) => file.type === "chunk")?.code;
const css = outputs.find((file) => file.type === "asset" && file.fileName.endsWith(".css"))?.source;
if (!javascript || !css || outputs.length !== 2)
  throw new Error("Expected one self-contained script and stylesheet.");
await mkdir(out, { recursive: true });
await writeFile(
  path.join(out, "device.html"),
  `<!doctype html>
<html lang="en" class="dark" data-device-library><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="color-scheme" content="dark light"><title>TikSong</title>
<style>${css}</style></head><body><div id="app"></div>
<script>${javascript.replace(/<\/script/gi, "<\\/script")}</script></body></html>`,
);
for (const entry of ["online-theme", "early-styles"])
  await build({
    root,
    configFile: false,
    publicDir: false,
    plugins: [react()],
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    build: {
      outDir: out,
      emptyOutDir: false,
      target: ["safari16.4", "chrome111"],
      lib: {
        entry: path.join(root, "src/mobile", entry + ".ts"),
        formats: ["iife"],
        name: entry === "early-styles" ? "TikSongEarlyStyles" : "TikSongOnlineTheme",
        fileName: () => entry + ".js",
      },
    },
  });
const login = await build({
  root,
  configFile: false,
  publicDir: false,
  resolve: { alias: { "@": path.join(root, "src") } },
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    write: false,
    target: ["safari16.4", "chrome111"],
    lib: {
      entry: path.join(root, "src/mobile/complete-login.ts"),
      formats: ["iife"],
      name: "TikSongLogin",
    },
  },
});
const script = (Array.isArray(login) ? login[0] : login).output[0].code;
await writeFile(
  path.join(out, "login.html"),
  `<!doctype html><html lang="en" data-native-login><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark light">
<title>TikSong</title><style>body{font:1rem system-ui;padding:24px}a{color:inherit}</style>
<p>Opening your library…</p><a href="https://tiksong.lovable.app/auth" hidden>Return to sign in</a>
<script id="session" type="application/json">TIKSONG_SESSION_DATA</script>
<script>${script.replace(/<\/script/gi, "<\\/script")}</script></html>`,
);
