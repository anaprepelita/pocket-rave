"use strict";
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { zipSync, unzipSync } = require("fflate");
const prettier = require("prettier");
const root = path.resolve(__dirname, "..");
const output = path.join(root, "build/publication");
function filesIn(directory) {
  return fs
    .readdirSync(path.join(root, directory), { withFileTypes: true })
    .flatMap((entry) => {
      const relative = directory + "/" + entry.name;
      if (entry.isSymbolicLink())
        throw Error("Symbolic links are not publication sources: " + relative);
      return entry.isDirectory() ? filesIn(relative) : [relative];
    })
    .sort();
}
const stages = [
  {
    id: "01-firmware",
    message: "feat(firmware): adaugă afișarea Pocket Rave pe OLED",
    validation: ["Compilează dist/PocketRaveLive pentru arduino:renesas_uno:minima"],
    files: [
      ".editorconfig",
      ".gitignore",
      ".clang-format",
      "dist/PocketRaveLive/PocketRaveLive.ino",
      "dist/PocketRaveLive/video_frame.h",
      "docs/MONTAJ.md",
    ],
  },
  {
    id: "02-core",
    message: "feat(core): adaugă logica pentru versuri și protocol",
    validation: ["node tests/core.test.cjs"],
    files: [...filesIn("src/core"), "tests/core.test.cjs"],
  },
  {
    id: "03-extension",
    message: "feat(sync): adaugă citirea playerului din browser",
    validation: [
      "node tests/extension.test.cjs",
      "node tests/page-bridge.test.cjs",
      "node tests/badge-state.test.cjs",
    ],
    files: [
      ...filesIn("ChromeSync"),
      "public-site.json",
      "extension-config.json",
      "dist/public-sync.js",
      "tests/extension.test.cjs",
      "tests/page-bridge.test.cjs",
      "tests/badge-state.test.cjs",
    ],
  },
  {
    id: "04-web",
    message: "feat(web): adaugă interfața și fluxul audio USB",
    validation: ["npm ci", "npm run lint", "npm test"],
    files: [
      "src/app.js",
      "dist/index.html",
      "dist/styles.css",
      "dist/rave-worklet.js",
      "dist/favicon.svg",
      "dist/sincronizare.txt",
      ...filesIn("dist/assets"),
      "scripts/build.cjs",
      "scripts/check.cjs",
      "scripts/package.cjs",
      "scripts/prepare-publication.cjs",
      "package.json",
      "package-lock.json",
      "eslint.config.mjs",
      ".prettierrc.json",
      "wrangler.json",
      "tests/audio.test.cjs",
      "tests/public-sync.test.cjs",
    ],
  },
  {
    id: "05-ci-docs",
    message: "ci: verifică proiectul și completează documentația",
    validation: ["npm run check"],
    files: [
      ".github/workflows/check.yml",
      "docs/ARHITECTURA.md",
      "docs/REVIZIE-TEHNICA.md",
      "docs/PUBLICARE-PE-ETAPE.md",
      "docs/PREZENTARE-TEHNICA.md",
      "README.md",
    ],
  },
];
async function main() {
  const snapshot = path.join(root, "build/github-readme-original.md");
  if (!fs.existsSync(snapshot))
    throw Error(
      "Missing saved GitHub README. Restore build/github-readme-original.md before preparing publication.",
    );
  const style = JSON.parse(fs.readFileSync(path.join(root, ".prettierrc.json"), "utf8"));
  const preservedReadme = await prettier.format(fs.readFileSync(snapshot, "utf8"), {
    ...style,
    filepath: "README.md",
  });
  fs.mkdirSync(output, { recursive: true });
  const assigned = new Set();
  const manifest = {
    repository: "anaprepelita/pocket-rave",
    mode: "incremental",
    readme: "Existing GitHub README, formatted without replacing its content",
    stages: [],
  };
  for (const stage of stages) {
    if (stage.message.length > 72 || stage.message.endsWith("."))
      throw Error("Invalid commit title: " + stage.message);
    const entries = {};
    const items = [];
    for (const relative of stage.files) {
      if (assigned.has(relative)) throw Error("Duplicate stage file: " + relative);
      if (relative.includes("..") || path.isAbsolute(relative))
        throw Error("Unsafe publication path");
      assigned.add(relative);
      const bytes =
        relative === "README.md"
          ? Buffer.from(preservedReadme)
          : fs.readFileSync(path.join(root, relative));
      entries[relative] = bytes;
      items.push({
        path: relative,
        sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
      });
    }
    const archive = zipSync(entries, { level: 6 });
    fs.writeFileSync(path.join(output, stage.id + ".zip"), archive);
    const verified = unzipSync(archive);
    for (const item of items)
      if (crypto.createHash("sha256").update(verified[item.path]).digest("hex") !== item.sha256)
        throw Error("Archive verification failed: " + item.path);
    manifest.stages.push({
      id: stage.id,
      message: stage.message,
      validation: stage.validation,
      files: items,
    });
  }
  fs.writeFileSync(path.join(output, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  fs.copyFileSync(
    path.join(root, "docs/PUBLICARE-PE-ETAPE.md"),
    path.join(output, "CITESTE-MA.md"),
  );
  console.log(
    "Prepared " +
      stages.length +
      " incremental archives, " +
      assigned.size +
      " files, verified SHA-256 contents. Existing README content preserved.",
  );
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
