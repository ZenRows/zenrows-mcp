import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

/** The scrape tool of a server started with ZENROWS_RESPONSE_TYPE set to `setting`. */
async function startWith(t: TestContext, setting: string | undefined) {
  if (setting === undefined) delete process.env.ZENROWS_RESPONSE_TYPE;
  else process.env.ZENROWS_RESPONSE_TYPE = setting;
  // src/server.ts reads the setting once, on import; the query string loads a fresh copy.
  const { createServer } = (await import(`../src/server.ts?setting=${setting}`)) as typeof import("../src/server.ts");

  const sent: Array<string | null> = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL) => {
    sent.push(new URL(String(url)).searchParams.get("response_type"));
    return new Response("page");
  });
  const client = new Client({ name: "test", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([createServer("k").connect(serverTransport), client.connect(clientTransport)]);
  t.after(() => client.close());

  const scrape = async (args: Record<string, unknown>) => {
    await client.callTool({ name: "scrape", arguments: { url: "https://example.com", ...args } });
    return sent.at(-1);
  };
  return { client, scrape };
}

// `sent` is the response_type in the API request; HTML is the API's default, so it is sent as none.
for (const { setting, advertised, sent } of [
  { setting: undefined, advertised: "markdown", sent: "markdown" },
  { setting: "", advertised: "markdown", sent: "markdown" },
  { setting: "markdown", advertised: "markdown", sent: "markdown" },
  { setting: "plaintext", advertised: "plaintext", sent: "plaintext" },
  { setting: "html", advertised: "html", sent: null },
  { setting: "HTML", advertised: "markdown", sent: "markdown" },
]) {
  test(`ZENROWS_RESPONSE_TYPE=${setting}: scrape without a response_type uses ${advertised}`, async (t) => {
    const { client, scrape } = await startWith(t, setting);
    assert.equal(await scrape({}), sent);
    assert.equal(await scrape({ response_type: null }), sent);

    const tool = (await client.listTools()).tools.find(({ name }) => name === "scrape");
    const schema = tool?.inputSchema.properties?.response_type as { default?: string };
    assert.equal(schema.default, advertised);
  });
}

test("a response_type in the call wins over ZENROWS_RESPONSE_TYPE", async (t) => {
  const { scrape } = await startWith(t, "plaintext");
  assert.equal(await scrape({ response_type: "markdown" }), "markdown");
  assert.equal(await scrape({ response_type: "html" }), null);
});
