import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ENTRY_PATTERN = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)\s*-\s*(.+)$/i;

export interface Site {
  name: string;
  url: string;
  description: string;
}

export const getUselessWebsitesSection = (
  markdown: string,
): string | undefined =>
  markdown.split(/^## Useless Websites\s*$/m)[1]?.split(/^## /m)[0];

export const parseUselessWebsites = (markdown: string): Site[] => {
  const section = getUselessWebsitesSection(markdown);

  if (!section) {
    throw new Error(
      'The "Useless Websites" section was not found in README.md.',
    );
  }

  const sites = section.split(/\r?\n/).flatMap((line) => {
    const match = line.match(ENTRY_PATTERN);

    if (!match) {
      return [];
    }

    const [, name = "", address = "", description = ""] = match;
    const url = new URL(address);

    if (!["http:", "https:"].includes(url.protocol)) {
      throw new Error(
        `Unsupported URL protocol for "${name}": ${url.protocol}`,
      );
    }

    return [
      {
        name: name.trim(),
        url: url.href,
        description: description
          .trim()
          .replace(/\\([*_`])/g, "$1")
          .replace(/\*\*(.*?)\*\*/g, "$1"),
      },
    ];
  });

  if (sites.length === 0) {
    throw new Error('No website entries were found under "Useless Websites".');
  }

  return sites;
};

export const build = (root: string): Site[] => {
  const readme = fs.readFileSync(path.join(root, "README.md"), "utf8");
  const sites = parseUselessWebsites(readme);
  const output = path.join(root, "dist");

  fs.mkdirSync(output, { recursive: true });

  fs.copyFileSync(
    path.join(root, "index.html"),
    path.join(output, "index.html"),
  );

  fs.writeFileSync(
    path.join(output, "sites.json"),
    `${JSON.stringify(sites, null, 2)}\n`,
  );

  return sites;
};

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const sites = build(root);

  console.log(`Built ${sites.length} website entries into dist/sites.json`);
}
