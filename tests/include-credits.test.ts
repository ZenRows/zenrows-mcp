import assert from "node:assert/strict";
import { test } from "node:test";
import { buildScrapeParams, creditsImage } from "../src/server.ts";

const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).buffer as ArrayBuffer;

test("include=credits is sent when asked", () => {
  const p = buildScrapeParams("k", { url: "https://example.com", include: "credits" });
  assert.equal(p.get("include"), "credits");
});

test("include is not sent by default", () => {
  assert.equal(buildScrapeParams("k", { url: "https://example.com" }).get("include"), null);
});

test("a wrapped screenshot becomes the image plus a credits line", () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).toString("base64");
  const result = creditsImage(encode({ content: png, encoding: "base64", credits: 5 }));
  assert.ok(result);
  assert.deepEqual(result.content[0], { type: "image", data: png, mimeType: "image/png" });
  assert.deepEqual(result.content[1], { type: "text", text: '{"credits":5,"encoding":"base64"}' });
});

test("a wrapped text page is left for the caller to return as text", () => {
  assert.equal(creditsImage(encode({ content: "<html></html>", encoding: "utf8", credits: 1 })), null);
});

test("a base64 body that is not an image is left as text", () => {
  const pdf = Buffer.from([0x25, 0x50, 0x44, 0x46]).toString("base64");
  assert.equal(creditsImage(encode({ content: pdf, encoding: "base64", credits: 5 })), null);
});

test("a body that is not JSON is left as text", () => {
  assert.equal(creditsImage(new TextEncoder().encode("<html></html>").buffer as ArrayBuffer), null);
});
