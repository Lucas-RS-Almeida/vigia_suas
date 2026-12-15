import { readFile, readdir } from "node:fs/promises";
import { resolve, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL("../", import.meta.url));
const folders = ["web/src", "api/src", "apps/web/src", "apps/api/src", "packages/contracts/src", "scripts"];
const files = ["web/index.html", "apps/web/index.html"];
const decoder = new TextDecoder("utf-8", { fatal: true });
const corrupted = /\uFFFD|\u00c3[\u0080-\u00bf]|\u00c2[\u0080-\u00bf]|\u00e2\u0080/;
let checked = 0;
const failures = [];

async function check(path) {
  try {
    const text = decoder.decode(await readFile(path));
    checked++;
    if (corrupted.test(text)) failures.push(`${relative(root, path)}: corrupted characters`);
  } catch (error) {
    if (error.code !== "ENOENT") failures.push(`${relative(root, path)}: invalid UTF-8 (${error.message})`);
  }
}

async function walk(path) {
  let entries;
  try { entries = await readdir(path, { withFileTypes: true }); }
  catch (error) { if (error.code === "ENOENT") return; throw error; }
  for (const entry of entries) {
    const child = resolve(path, entry.name);
    if (entry.isDirectory()) await walk(child);
    else if (entry.isFile() && /\.(?:[cm]?[jt]sx?|css|html|json)$/.test(entry.name)) await check(child);
  }
}

for (const folder of folders) await walk(resolve(root, folder));
for (const file of files) await check(resolve(root, file));
if (failures.length) {
  console.error(`Encoding check failed:\n${failures.join("\n")}`);
  process.exitCode = 1;
} else console.log(`UTF-8 encoding verified in ${checked} files.`);
