import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
const section = readme
  .split(/^## Useless Websites\s*$/m)[1]
  ?.split(/^## /m)[0];

if (!section) {
  throw new Error('The "Useless Websites" section was not found in README.md.');
}

const sites = section.split(/\r?\n/).flatMap((line) => {
  const match = line.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)\s*-\s*(.+)$/);
  if (!match) return [];

  const [, name, address, description] = match;
  const url = new URL(address);
  if (!["http:", "https:"].includes(url.protocol)) {
    throw new Error(`Unsupported URL protocol for "${name}": ${url.protocol}`);
  }

  return [{
    name: name.trim(),
    url: url.href,
    description: description
      .trim()
      .replace(/\\([*_`])/g, "$1")
      .replace(/\*\*(.*?)\*\*/g, "$1"),
  }];
});

if (sites.length === 0) {
  throw new Error('No website entries were found under "Useless Websites".');
}

const output = path.join(root, "dist");
fs.mkdirSync(output, { recursive: true });
fs.copyFileSync(path.join(root, "index.html"), path.join(output, "index.html"));
fs.writeFileSync(path.join(output, "sites.json"), `${JSON.stringify(sites, null, 2)}\n`);
console.log(`Built ${sites.length} website entries into dist/sites.json`);
