import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import assert from "node:assert/strict";

import {
  build,
  getUselessWebsitesSection,
  parseUselessWebsites,
} from "./build.ts";

test("getUselessWebsitesSection returns only the Useless Websites section", () => {
  const markdown = `# Example

## Useless Websites

[Test](https://example.com) - Test.

## Contributing

Contributing text.
`;

  assert.match(
    getUselessWebsitesSection(markdown) ?? "",
    /\[Test\]\(https:\/\/example\.com\)/,
  );

  assert.doesNotMatch(
    getUselessWebsitesSection(markdown) ?? "",
    /Contributing text/,
  );
});

test("parseUselessWebsites creates normalized site entries", () => {
  const markdown = `## Useless Websites

[Test Site](https://example.com/test) - A **bold** description with \\*stars\\*.
[No Description Ending?](http://example.org) - No description.
`;

  assert.deepEqual(parseUselessWebsites(markdown), [
    {
      name: "Test Site",
      url: "https://example.com/test",
      description: "A bold description with *stars*.",
    },
    {
      name: "No Description Ending?",
      url: "http://example.org/",
      description: "No description.",
    },
  ]);
});

test("parseUselessWebsites rejects a missing section", () => {
  assert.throws(
    () => parseUselessWebsites("# No websites here"),
    /Useless Websites.*was not found/,
  );
});

test("parseUselessWebsites rejects a section without entries", () => {
  assert.throws(
    () => parseUselessWebsites("## Useless Websites\n\nNo entries."),
    /No website entries were found/,
  );
});

test("build creates dist/index.html and dist/sites.json", (context) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "awesome-build-"));

  context.after(() => fs.rmSync(root, { recursive: true, force: true }));

  fs.writeFileSync(
    path.join(root, "README.md"),
    `## Useless Websites

[Test](https://example.com) - A test website.
`,
  );

  fs.writeFileSync(path.join(root, "index.html"), "<html>Test</html>");

  const sites = build(root);

  assert.equal(sites.length, 1);

  assert.equal(
    fs.readFileSync(path.join(root, "dist", "index.html"), "utf8"),
    "<html>Test</html>",
  );

  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(root, "dist", "sites.json"), "utf8")),
    [
      {
        name: "Test",
        url: "https://example.com/",
        description: "A test website.",
      },
    ],
  );
});

test("carousel recreates iframe previews when navigation changes slides", () => {
  const source = fs.readFileSync(
    new URL("../src/app.ts", import.meta.url),
    "utf8",
  );

  assert.match(source, /cloneNode\(false\)/);
  assert.match(source, /replaceWith\(nextFrame\)/);
  assert.match(source, /removeAttribute\("src"\)/);
});
