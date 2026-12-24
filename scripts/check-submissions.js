import path from "node:path";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

const ENTRY_PATTERN = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)\s*-\s*(.+)$/i;

// prettier-ignore
const getSection = (markdown) => markdown.split(/^## Useless Websites\s*$/m)[1]?.split(/^## /m)[0] || "";

export const parseEntries = (markdown) =>
  getSection(markdown)
    .split(/\r?\n/)
    .flatMap((line) => {
      const match = line.match(ENTRY_PATTERN);
      if (!match) return [];

      return [
        {
          name: match[1].trim(),
          url: normalizeUrl(match[2]),
        },
      ];
    });

export const normalizeUrl = (address) => {
  const url = new URL(address);

  url.hash = "";
  url.search = url.search === "?" ? "" : url.search;
  url.hostname = url.hostname.toLowerCase();
  url.protocol = url.protocol.toLowerCase();

  if (
    (url.protocol === "http:" && url.port === "80") ||
    (url.protocol === "https:" && url.port === "443")
  ) {
    url.port = "";
  }

  url.pathname = url.pathname.replace(/\/+$/, "") || "/";

  return url.href.replace(/\/$/, "");
};

const git = (...args) =>
  execFileSync("/usr/bin/git", args, {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: "/usr/bin:/bin",
    },
  });

export const getAddedEntries = (baseRef, headRef) => {
  const baseMarkdown = git("show", `${baseRef}:README.md`);
  const headMarkdown = readFileSync("README.md", "utf8");
  const baseUrls = new Set(parseEntries(baseMarkdown).map(({ url }) => url));
  const diff = git("diff", "--unified=0", baseRef, headRef, "--", "README.md");
  const addedUrls = new Map();

  for (const line of diff.split(/\r?\n/)) {
    if (!line.startsWith("+") || line.startsWith("+++")) {
      continue;
    }

    const match = line.slice(1).match(ENTRY_PATTERN);

    if (!match) {
      continue;
    }

    const name = match[1].trim();
    const url = normalizeUrl(match[2]);

    addedUrls.set(url, name);
  }

  return {
    baseUrls,
    addedUrls,
    headMarkdown,
  };
};

export const checkDuplicateSubmissions = ({
  baseUrls,
  addedUrls,
  headMarkdown,
}) => {
  const headEntries = parseEntries(headMarkdown);
  const headUrlCounts = new Map();
  const failures = [];

  for (const { url } of headEntries) {
    headUrlCounts.set(url, (headUrlCounts.get(url) || 0) + 1);
  }

  for (const [url, name] of addedUrls) {
    if (baseUrls.has(url)) {
      failures.push(
        `Duplicate submission: "${name}" (${url}) already exists in the base README.`,
      );
    } else if ((headUrlCounts.get(url) || 0) > 1) {
      failures.push(
        `Duplicate submission: "${name}" (${url}) is listed more than once in the submitted README.`,
      );
    }
  }

  return failures;
};

export const checkBrowserLoads = async (
  addedUrls,
  launchBrowser = () => chromium.launch({ headless: true }),
) => {
  if (addedUrls.size === 0) {
    return [];
  }

  const failures = [];
  const browser = await launchBrowser();

  try {
    for (const [url, name] of addedUrls) {
      const context = await browser.newContext({
        userAgent:
          "Mozilla/5.0 (compatible; awesome-useless-websites-check/1.0)",
      });
      const page = await context.newPage();

      try {
        const response = await page.goto(url, {
          waitUntil: "domcontentloaded",
          timeout: 30_000,
        });

        if (!response) {
          failures.push(
            `Browser load failed: "${name}" (${url}) returned no response.`,
          );
        } else if (response.status() >= 400) {
          failures.push(
            `Browser load failed: "${name}" (${url}) returned HTTP ${response.status()}.`,
          );
        }
      } catch (error) {
        failures.push(
          `Browser load failed: "${name}" (${url}) - ${error.message}`,
        );
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }

  return failures;
};

export async function main() {
  const [baseRef = "HEAD^", headRef = "HEAD"] = process.argv.slice(2);

  const { baseUrls, addedUrls, headMarkdown } = getAddedEntries(
    baseRef,
    headRef,
  );

  const failures = checkDuplicateSubmissions({
    baseUrls,
    addedUrls,
    headMarkdown,
  });

  if (addedUrls.size === 0) {
    console.log("No new website submissions found in README.md.");
  } else {
    console.log(`Checking ${addedUrls.size} new website submission(s)...`);
  }

  if (addedUrls.size > 0) {
    const browserFailures = await checkBrowserLoads(addedUrls);

    failures.push(...browserFailures);
  }

  if (failures.length > 0) {
    console.error(
      `\nSubmission check failed with ${failures.length} problem(s):`,
    );
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
  } else if (addedUrls.size > 0) {
    console.log("\nAll new website submissions passed.");
  }
}

const isMainModule =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
