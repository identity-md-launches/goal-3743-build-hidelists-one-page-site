// Entry for `npm test` (`node --test test/`). Node 22 and Node 24 both resolve the directory
// argument to this one file and run it as the only test file, so it reads the folder and imports
// every test/*.test.mjs that exists, each once, in name order. Subfolders (fixtures, scratch) are
// not read; the fixture ends in .txt so no runner takes it for a test.
"use strict";
const { readdirSync } = require("node:fs");
const { join } = require("node:path");
const { pathToFileURL } = require("node:url");

const files = readdirSync(__dirname, { withFileTypes: true })
  .filter((d) => d.isFile() && d.name.endsWith(".test.mjs"))
  .map((d) => d.name)
  .sort();

(async () => {
  for (const name of files) await import(pathToFileURL(join(__dirname, name)).href);
})().catch((e) => { console.error(e); process.exitCode = 1; });
