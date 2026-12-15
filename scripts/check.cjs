"use strict";
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const { unzipSync } = require("fflate");
const root = path.resolve(__dirname, "..");
const dist = path.join(root, "dist");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const html = read("dist/index.html");
const app = read("dist/app.js");
const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
assert.equal(new Set(ids).size, ids.length, "HTML IDs must be unique");
for (const match of app.matchAll(/\$\("([^"]+)"\)/g)) {
  assert.ok(ids.includes(match[1]), "Unknown DOM ID: " + match[1]);
}
for (const match of html.matchAll(/(?:src|href)="([^"#]+)"/g)) {
  if (match[1] === "/" || /^(?:https?:|data:)/.test(match[1])) continue;
  const relative = match[1].split("?")[0].replace(/^\//, "");
  const target = path.resolve(dist, relative);
  assert.ok(target.startsWith(dist + path.sep), "Asset must remain inside dist");
  assert.ok(fs.statSync(target).isFile(), "Missing asset: " + relative);
}
assert.ok(!/<script>/.test(html), "Application logic belongs in app.js");
for (const folder of ["dist", "ChromeSync", "scripts", "tests"]) {
  for (const name of fs.readdirSync(path.join(root, folder))) {
    if (/\.(?:js|cjs)$/.test(name)) new vm.Script(read(folder + "/" + name), { filename: name });
  }
}
for (const name of [
  "package.json",
  "public-site.json",
  "extension-config.json",
  "wrangler.json",
  "ChromeSync/manifest.json",
])
  JSON.parse(read(name));
assert.equal(
  read("dist/PocketRaveLive.ino"),
  read("dist/PocketRaveLive/PocketRaveLive.ino"),
  "Firmware download copy must match the canonical sketch; run npm run package",
);
assert.ok(
  fs
    .readFileSync(path.join(dist, "video_frame.h"))
    .equals(fs.readFileSync(path.join(dist, "PocketRaveLive/video_frame.h"))),
  "Animation headers must match",
);
console.log(
  "PASS: JavaScript syntax, unique and valid DOM IDs, local assets, JSON configuration and firmware copies",
);

// Generated downloads must contain exactly the current source bytes.
for (const [archive, folder, prefix, expected] of [
  [
    "PocketRaveLive.zip",
    "dist/PocketRaveLive",
    "PocketRaveLive",
    ["PocketRaveLive.ino", "video_frame.h"],
  ],
  [
    "pocket-rave-sync.zip",
    "ChromeSync",
    "ChromeSync",
    [
      "manifest.json",
      "background.js",
      "content.js",
      "page-bridge.js",
      "README.md",
      "icons/icon-16.png",
      "icons/icon-48.png",
      "icons/icon-128.png",
    ],
  ],
]) {
  const entries = unzipSync(fs.readFileSync(path.join(dist, archive)));
  assert.deepEqual(Object.keys(entries).sort(), expected.map((name) => prefix + "/" + name).sort());
  for (const name of expected)
    assert.ok(
      Buffer.from(entries[prefix + "/" + name]).equals(
        fs.readFileSync(path.join(root, folder, name)),
      ),
      "Stale download entry: " + name,
    );
}
console.log("PASS: firmware and extension downloads contain only current, required source files");
