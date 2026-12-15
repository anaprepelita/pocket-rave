"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { zipSync } = require("fflate");
const root = path.resolve(__dirname, "..");
const dist = path.join(root, "dist");

// Package only known source files, excluding IDE settings and extracted copies.
function writePackage(fileName, sourceFolder, prefix, files) {
  const entries = {};
  for (const name of files)
    entries[prefix + "/" + name] = fs.readFileSync(path.join(sourceFolder, name));
  fs.writeFileSync(path.join(dist, fileName), zipSync(entries, { level: 6 }));
}
const sketchRoot = path.join(dist, "PocketRaveLive");
const sketchFiles = ["PocketRaveLive.ino", "video_frame.h"];
writePackage("PocketRaveLive.zip", sketchRoot, "PocketRaveLive", sketchFiles);
for (const name of sketchFiles) fs.copyFileSync(path.join(sketchRoot, name), path.join(dist, name));
writePackage("pocket-rave-sync.zip", path.join(root, "ChromeSync"), "ChromeSync", [
  "manifest.json",
  "background.js",
  "content.js",
  "page-bridge.js",
  "README.md",
  "icons/icon-16.png",
  "icons/icon-48.png",
  "icons/icon-128.png",
]);
console.log("Prepared firmware and extension ZIPs from canonical sources.");
