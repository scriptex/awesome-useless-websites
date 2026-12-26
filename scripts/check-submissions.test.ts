import test from "node:test";
import assert from "node:assert/strict";

import {
  checkBrowserLoads,
  checkDuplicateSubmissions,
  checkEntryFormat,
  getAddedEntries,
  normalizeUrl,
  parseEntries,
  type BrowserLike,
} from "./check-submissions.ts";

const createMockBrowser = ({
  status = 200,
  error,
}: {
  status?: number;
  error?: Error;
}): BrowserLike & { closed: boolean } => ({
  closed: false,
  async newContext() {
    return {
      async newPage() {
        return {
          async goto() {
            if (error) throw error;
            return { status: () => status };
          },
        };
      },
      async close() {},
    };
  },
  async close() {
    this.closed = true;
  },
});

test("parseEntries returns normalized entries from the Useless Websites section", () => {
  const markdown = `# Example

## Useless Websites

[Test Site](HTTPS://Example.COM/a/?) - Test description.

## Contributing

[Ignore Me](https://example.com/ignored) - Not a submission.
`;

  assert.deepEqual(parseEntries(markdown), [
    {
      name: "Test Site",
      url: "https://example.com/a",
    },
  ]);
});

test("normalizeUrl removes fragments, default ports, trailing slashes, and lowercases the host", () => {
  assert.equal(
    normalizeUrl("HTTPS://Example.COM:443/path/#section"),
    "https://example.com/path",
  );
});

const EXISTING = "[Existing](https://www.example.com/site) - Existing site.";

const readme = (...lines: string[]): string =>
  `## Useless Websites\n\n${lines.join("\n\n")}\n\n## Contributing\n`;

test("duplicate check detects a submission in the base README", () => {
  for (const url of [
    "https://www.example.com/site",
    "http://www.example.com/site/",
    "https://example.com/site",
  ]) {
    const failures = checkDuplicateSubmissions(
      readme(EXISTING),
      readme(EXISTING, `[Again](${url}) - Same site.`),
    );

    assert.equal(failures.length, 1, url);
    assert.match(
      failures[0] ?? "",
      /"Again".*already exists in the base README/,
    );
  }
});

test("duplicate check detects the same URL twice in the submitted README", () => {
  const failures = checkDuplicateSubmissions(
    readme(EXISTING),
    readme(
      EXISTING,
      "[First](https://example.com/new) - First site.",
      "[Second](https://example.com/new) - Second site.",
    ),
  );

  assert.equal(failures.length, 1);
  assert.match(failures[0] ?? "", /listed more than once/);
});

test("editing an existing entry is neither a duplicate nor a submission", () => {
  const base = readme(EXISTING);
  const head = readme("[Renamed](https://www.example.com/site) - New text.");

  assert.deepEqual(checkDuplicateSubmissions(base, head), []);
  assert.deepEqual(checkEntryFormat(base, head), []);
  assert.equal(getAddedEntries(base, head).size, 0);
});

test("changing the URL of an existing entry is checked but is not a duplicate", () => {
  const base = readme(EXISTING);
  const head = readme("[Existing](https://example.com/site) - Existing site.");

  assert.deepEqual(checkDuplicateSubmissions(base, head), []);
  assert.deepEqual(
    [...getAddedEntries(base, head).keys()],
    ["https://example.com/site"],
  );
});

test("format check rejects malformed entries", () => {
  for (const line of [
    "[New](https://example.com/new) – En dash.",
    "- [New](https://example.com/new) - List item.",
    "[New](https://example.com/new)",
    "[New](example.com/new) - No protocol.",
    "[New](https://example.com/new_(site)) - Parentheses.",
  ]) {
    const failures = checkEntryFormat(readme(EXISTING), readme(EXISTING, line));

    assert.equal(failures.length, 1, line);
    assert.match(failures[0] ?? "", /Invalid format/);
  }
});

test("format check rejects entries outside the Useless Websites section", () => {
  const base = readme(EXISTING);
  const failures = checkEntryFormat(
    base,
    `${base}\n[New](https://example.com/new) - Misplaced.\n`,
  );

  assert.equal(failures.length, 1);
  assert.match(failures[0] ?? "", /Misplaced submission/);
});

test("format check accepts valid entries and new category headings", () => {
  assert.deepEqual(
    checkEntryFormat(
      readme(EXISTING),
      readme(EXISTING, "### Games", "[New](https://example.com/new) - New."),
    ),
    [],
  );
});

test("browser check passes for a successful HTTP response", async () => {
  const browser = createMockBrowser({ status: 200 });
  const failures = await checkBrowserLoads(
    new Map([["https://example.com", "Test"]]),
    async () => browser,
  );

  assert.deepEqual(failures, []);
  assert.equal(browser.closed, true);
});

test("browser check fails for HTTP 404", async () => {
  const browser = createMockBrowser({ status: 404 });
  const failures = await checkBrowserLoads(
    new Map([["https://example.com", "Missing"]]),
    async () => browser,
  );

  assert.equal(failures.length, 1);
  assert.match(failures[0] ?? "", /HTTP 404/);
});

test("browser check fails when navigation throws", async () => {
  const browser = createMockBrowser({
    error: new Error("net::ERR_CONNECTION_REFUSED"),
  });

  const failures = await checkBrowserLoads(
    new Map([["https://example.com", "Offline"]]),
    async () => browser,
  );

  assert.equal(failures.length, 1);
  assert.match(failures[0] ?? "", /ERR_CONNECTION_REFUSED/);
});

test("browser check does not launch for no submissions", async () => {
  let launched = false;

  const failures = await checkBrowserLoads(new Map(), async () => {
    launched = true;

    return createMockBrowser({});
  });

  assert.deepEqual(failures, []);
  assert.equal(launched, false);
});
