// Runs against the real Chromium and the built website: `npm run build` first.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";

import { chromium } from "playwright";

import { checkBrowserLoads } from "./check-submissions.ts";

const readBuilt = (file: string): string =>
  readFileSync(new URL(`../dist/${file}`, import.meta.url), "utf8");

let origin = "";

const server = createServer((request, response) => {
  const send = (type: string, body: string, status = 200) =>
    response.writeHead(status, { "content-type": type }).end(body);

  switch (request.url) {
    case "/":
      return send("text/html", readBuilt("index.html"));
    case "/app.css":
      return send("text/css", readBuilt("app.css"));
    case "/app.js":
      return send("text/javascript", readBuilt("app.js"));
    case "/sites.json":
      return send(
        "application/json",
        JSON.stringify(
          ["One", "Two"].map((name) => ({
            name,
            url: `${origin}/site`,
            description: `Site ${name}.`,
          })),
        ),
      );
    case "/site":
      return send("text/html", "<h1>Site</h1>");
    default:
      return send("text/plain", "Not found", 404);
  }
});

before(async () => {
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );

  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.close();
  server.closeAllConnections();
});

test("submission check accepts a working website and rejects a missing one", async () => {
  const failures = await checkBrowserLoads(
    new Map([
      [`${origin}/site`, "Working"],
      [`${origin}/missing`, "Missing"],
    ]),
  );

  assert.equal(failures.length, 1);
  assert.match(failures[0] ?? "", /"Missing".*HTTP 404/);
});

test("built website lists the sites and navigates between them", async () => {
  const browser = await chromium.launch();

  try {
    const page = await browser.newPage();
    const errors: Error[] = [];

    page.on("pageerror", (error) => errors.push(error));
    page.setDefaultTimeout(10_000);

    await page.goto(origin);
    await page.locator("#site-name", { hasText: "One" }).waitFor();
    assert.equal(await page.locator("#progress").getAttribute("value"), "50");
    assert.equal(
      await page
        .locator("#progress")
        .evaluate((element) => getComputedStyle(element).height),
      "3px",
      "app.css is applied",
    );
    await page.locator("#next").click();
    await page.locator("#site-name", { hasText: "Two" }).waitFor();
    assert.equal(await page.locator("#progress").getAttribute("value"), "100");

    const preview = await (
      await page.locator("#slide-frame").elementHandle()
    )?.contentFrame();

    await preview?.waitForURL(`${origin}/site`);
    assert.equal(
      await preview?.evaluate(() => self.origin),
      "null",
      "the preview is sandboxed after changing slides",
    );

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
