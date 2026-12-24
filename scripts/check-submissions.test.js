import test from "node:test";
import assert from "node:assert/strict";

import {
  checkBrowserLoads,
  checkDuplicateSubmissions,
  normalizeUrl,
  parseEntries,
} from "./check-submissions.js";

const createMockBrowser = ({ status, error }) => ({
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

test("duplicate check detects a submission in the base README", () => {
  const url = "https://example.com/site";
  const headMarkdown = `## Useless Websites

[Existing](https://example.com/site) - Existing site.
`;

  const failures = checkDuplicateSubmissions({
    baseUrls: new Set([url]),
    addedUrls: new Map([[url, "Existing"]]),
    headMarkdown,
  });

  assert.equal(failures.length, 1);
  assert.match(failures[0], /already exists in the base README/);
});

test("duplicate check detects the same URL twice in the submitted README", () => {
  const url = "https://example.com/site";
  const headMarkdown = `## Useless Websites

[First](https://example.com/site) - First site.
[Second](https://example.com/site) - Second site.
`;

  const failures = checkDuplicateSubmissions({
    baseUrls: new Set(),
    addedUrls: new Map([[url, "Second"]]),
    headMarkdown,
  });

  assert.equal(failures.length, 1);
  assert.match(failures[0], /listed more than once/);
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
  assert.match(failures[0], /HTTP 404/);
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
  assert.match(failures[0], /ERR_CONNECTION_REFUSED/);
});

test("browser check does not launch for no submissions", async () => {
  let launched = false;

  const failures = await checkBrowserLoads(new Map(), async () => {
    launched = true;
  });

  assert.deepEqual(failures, []);
  assert.equal(launched, false);
});
