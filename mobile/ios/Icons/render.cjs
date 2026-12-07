// Render the site's installed lucide-react icons. Authoring also needs @resvg/resvg-js and pngjs.
// The iOS build uses the checked-in assets and does not run this script.
const fs = require("node:fs");
const path = require("node:path");
const { Resvg } = require("@resvg/resvg-js");
const { PNG } = require("pngjs");

const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const lucide = require("lucide-react");
const symbols = {
  "arrow-circle-down": "CircleArrowDown",
  "arrow-left": "ArrowLeft",
  "arrows-clockwise": "RefreshCw",
  books: "Library",
  camera: "Camera",
  "caret-down": "ChevronDown",
  "caret-right": "ChevronRight",
  "check-circle": "CircleCheck",
  "clipboard-text": "ClipboardPaste",
  crown: "Crown",
  "dots-six-vertical": "GripVertical",
  "dots-three": "Ellipsis",
  "download-simple": "Download",
  globe: "Globe",
  "link-simple": "Link2",
  "list-plus": "ListPlus",
  "magnifying-glass": "Search",
  "music-note": "Music2",
  pause: "Pause",
  play: "Play",
  playlist: "ListMusic",
  repeat: "Repeat",
  shield: "ShieldCheck",
  "shield-off": "ShieldOff",
  "image-off": "ImageOff",
  "play-outline": "Play",
  pencil: "Pencil",
  ban: "Ban",
  shuffle: "Shuffle",
  "skip-back": "SkipBack",
  "skip-forward": "SkipForward",
  "speaker-high": "Volume2",
  trash: "Trash2",
  user: "UserRound",
  "repeat-one": "Repeat1",
  settings: "Settings",
  history: "History",
  following: "UserRoundCheck",
  follow: "UserRoundPlus",
  check: "Check",
};
const outline = path.join(__dirname, "Outline");
fs.mkdirSync(outline, { recursive: true });
for (const [name, component] of Object.entries(symbols)) {
  const solid = ["pause", "play", "skip-back", "skip-forward"].includes(name);
  const svg = renderToStaticMarkup(
    React.createElement(lucide[component], {
      size: 24,
      color: "#fff",
      strokeWidth: 2,
      fill: solid ? "#fff" : "none",
    }),
  );
  const glyph = new Resvg(svg, { fitTo: { mode: "width", value: 128 } }).render();
  fs.writeFileSync(path.join(outline, name + ".png"), glyph.asPng());
}

const prism = fs.readFileSync(path.join(__dirname, "Prism.svg"), "utf8");
const home = path.join(__dirname, "Home");
fs.mkdirSync(home, { recursive: true });
for (const [name, size] of Object.entries({
  "Icon60@2x": 120,
  "Icon60@3x": 180,
  Icon76: 76,
  "Icon76@2x": 152,
  "Icon83.5@2x": 167,
})) {
  const icon = new Resvg(prism, { fitTo: { mode: "width", value: size } }).render();
  const png = PNG.sync.write({ width: size, height: size, data: icon.pixels }, { colorType: 2 });
  fs.writeFileSync(path.join(home, name + ".png"), png);
}
