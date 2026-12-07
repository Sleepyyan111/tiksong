// Maintainer tool. Requires @phosphor-icons/core 2.1.1, @resvg/resvg-js 2.6.2 and pngjs 7.
// The iOS build uses the checked-in assets and does not run this script.
const fs = require("node:fs");
const path = require("node:path");
const { Resvg } = require("@resvg/resvg-js");
const { PNG } = require("pngjs");

const glyphs = [
  "arrow-circle-down", "arrow-left", "arrows-clockwise", "books", "camera", "caret-down",
  "caret-right", "check-circle", "clipboard-text", "crown", "dots-six-vertical", "dots-three",
  "download-simple", "globe", "link-simple", "list-plus", "magnifying-glass", "music-note",
  "pause", "play", "playlist", "repeat", "shield", "shuffle", "skip-back", "skip-forward",
  "speaker-high", "trash", "user",
];
const regular = path.dirname(require.resolve("@phosphor-icons/core/assets/regular/playlist.svg"));
const outline = path.join(__dirname, "Outline");
fs.mkdirSync(outline, { recursive: true });
for (const name of glyphs) {
  const svg = fs.readFileSync(path.join(regular, name + ".svg"), "utf8").replaceAll("currentColor", "#fff");
  const glyph = new Resvg(svg, { fitTo: { mode: "width", value: 128 } }).render();
  fs.writeFileSync(path.join(outline, name + ".png"), glyph.asPng());
}

const prism = fs.readFileSync(path.join(__dirname, "Prism.svg"), "utf8");
const home = path.join(__dirname, "Home");
fs.mkdirSync(home, { recursive: true });
for (const [name, size] of Object.entries({
  "Icon60@2x": 120, "Icon60@3x": 180, "Icon76": 76, "Icon76@2x": 152, "Icon83.5@2x": 167,
})) {
  const icon = new Resvg(prism, { fitTo: { mode: "width", value: size } }).render();
  const png = PNG.sync.write({ width: size, height: size, data: icon.pixels }, { colorType: 2 });
  fs.writeFileSync(path.join(home, name + ".png"), png);
}
