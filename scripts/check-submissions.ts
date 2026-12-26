import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { chromium } from "playwright";

import { ENTRY_PATTERN } from "./build.ts";

interface Entry {
  name: string;
  url: string;
}

// The parts of Playwright's API used here, so that tests can provide a fake.
export interface BrowserLike {
  newContext(options: { userAgent: string }): Promise<{
    newPage(): Promise<{
      goto(
        url: string,
        options: { waitUntil: "domcontentloaded"; timeout: number },
      ): Promise<{ status(): number } | null>;
    }>;
    close(): Promise<void>;
  }>;
  close(): Promise<void>;
}

// prettier-ignore
const getSection = (markdown: string): string => markdown.split(/^## Useless Websites\s*$/m)[1]?.split(/^## /m)[0] || "";

export const parseEntries = (markdown: string): Entry[] =>
  getSection(markdown)
    .split(/\r?\n/)
    .flatMap((line) => {
      const [, name, address] = line.match(ENTRY_PATTERN) ?? [];
      if (!name || !address) return [];

      return [
        {
          name: name.trim(),
          url: normalizeUrl(address),
        },
      ];
    });

export const normalizeUrl = (address: string): string => {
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

// Treats http/https and www/non-www variants of an address as the same website.
const getDuplicateKey = (url: string): string =>
  url.replace(/^https?:\/\/(www\.)?/, "");

const git = (...args: string[]): string =>
  execFileSync("/usr/bin/git", args, {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: "/usr/bin:/bin",
    },
  });

const readReadme = (ref: string): string => git("show", `${ref}:README.md`);

export const getAddedEntries = (
  baseMarkdown: string,
  headMarkdown: string,
): Map<string, string> => {
  const baseUrls = new Set(parseEntries(baseMarkdown).map(({ url }) => url));

  // Entries which keep their URL are edits, not submissions.
  const addedUrls = new Map(
    parseEntries(headMarkdown)
      .filter(({ url }) => !baseUrls.has(url))
      .map(({ url, name }) => [url, name]),
  );

  return addedUrls;
};

export const checkEntryFormat = (
  baseMarkdown: string,
  headMarkdown: string,
): string[] => {
  const baseLines = new Set(baseMarkdown.split(/\r?\n/));
  const sectionLines = new Set(getSection(headMarkdown).split(/\r?\n/));
  const failures: string[] = [];

  for (const line of headMarkdown.split(/\r?\n/)) {
    if (baseLines.has(line)) continue;

    const isEntry = ENTRY_PATTERN.test(line);

    if (!sectionLines.has(line)) {
      if (isEntry) {
        failures.push(
          `Misplaced submission: "${line}" must be in the "Useless Websites" section.`,
        );
      }
    } else if (!isEntry && /:\/\/|\]\(|^\W*\[/.test(line)) {
      failures.push(
        `Invalid format: "${line}" must look like "[Website Name](https://example.com) - Website Description." (encode parentheses in the link as %28 and %29).`,
      );
    }
  }

  return failures;
};

export const checkDuplicateSubmissions = (
  baseMarkdown: string,
  headMarkdown: string,
): string[] => {
  const countByKey = (markdown: string): Map<string, number> => {
    const counts = new Map<string, number>();

    for (const { url } of parseEntries(markdown)) {
      const key = getDuplicateKey(url);

      counts.set(key, (counts.get(key) || 0) + 1);
    }

    return counts;
  };

  const baseCounts = countByKey(baseMarkdown);
  const headCounts = countByKey(headMarkdown);
  const failures: string[] = [];

  // New entries belong at the bottom, so start there to name the new one.
  for (const { name, url } of parseEntries(headMarkdown).reverse()) {
    const key = getDuplicateKey(url);
    const baseCount = baseCounts.get(key) || 0;
    const headCount = headCounts.get(key) || 0;

    if (headCount < 2 || headCount <= baseCount) continue;

    // Report each website once.
    headCounts.set(key, 0);

    failures.push(
      baseCount > 0
        ? `Duplicate submission: "${name}" (${url}) already exists in the base README.`
        : `Duplicate submission: "${name}" (${url}) is listed more than once in the submitted README.`,
    );
  }

  return failures;
};

export const checkBrowserLoads = async (
  addedUrls: Map<string, string>,
  launchBrowser: () => Promise<BrowserLike> = () =>
    chromium.launch({ headless: true }),
): Promise<string[]> => {
  if (addedUrls.size === 0) {
    return [];
  }

  const failures: string[] = [];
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
          `Browser load failed: "${name}" (${url}) - ${error instanceof Error ? error.message : error}`,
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

export async function main(): Promise<void> {
  const [baseRef = "HEAD^", headRef = "HEAD"] = process.argv.slice(2);

  const baseMarkdown = readReadme(baseRef);
  const headMarkdown = readReadme(headRef);
  const addedUrls = getAddedEntries(baseMarkdown, headMarkdown);

  const failures = [
    ...checkEntryFormat(baseMarkdown, headMarkdown),
    ...checkDuplicateSubmissions(baseMarkdown, headMarkdown),
  ];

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
