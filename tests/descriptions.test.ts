import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer, INSTRUCTIONS } from "../src/server.ts";

// Directory reviewers read tool descriptions against rules on bypassing third-party access
// controls (https://developers.openai.com/plugins/plugin-guidelines). Descriptions say what a
// tool does and costs, not that it gets past a site's defences.
const FLAGGED = /stealth|anti-?bot|get past|site blocks|protected/i;

async function listTools(hosted: boolean) {
  const server = createServer("k", undefined, { hosted });
  const client = new Client({ name: "descriptions-test", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    return (await client.listTools()).tools;
  } finally {
    await client.close();
  }
}

for (const hosted of [false, true]) {
  test(`no tool or parameter description uses circumvention wording (hosted=${hosted})`, async () => {
    const tools = await listTools(hosted);
    assert.ok(tools.length > 0, "server advertises no tools");

    const hits: string[] = [];
    for (const tool of tools) {
      if (FLAGGED.test(tool.description ?? "")) hits.push(tool.name);
      const properties = (tool.inputSchema?.properties ?? {}) as Record<string, { description?: string }>;
      for (const [param, schema] of Object.entries(properties)) {
        if (FLAGGED.test(schema.description ?? "")) hits.push(`${tool.name}.${param}`);
      }
    }
    assert.deepEqual(hits, []);
  });
}

test("the server sends instructions at initialize, in the same wording rules", async () => {
  const server = createServer("k", undefined, { hosted: true });
  const client = new Client({ name: "descriptions-test", version: "0.0.0" });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  try {
    const instructions = client.getInstructions() ?? "";
    assert.match(instructions, /scrape/);
    assert.doesNotMatch(instructions, FLAGGED);
  } finally {
    await client.close();
  }
});

// Directory reviewers reject descriptions that give the model orders. Tools join this list as
// their descriptions are rewritten.
const DESCRIBES_ONLY = [
  "scrape",
  "extract",
  "prepare_domain",
  "prepared_domain_status",
  "batch_create",
  "batch_wait",
  "batch_results",
  "batch_content",
  "crawl_create",
  "crawl_wait",
  "crawl_results",
  "browser_navigate",
  "browser_close",
];
// Orders only: "another batch_wait call goes on waiting" is a fact and passes.
const DIRECTIVE =
  /\bdo not (?:retry|call|prepare|resubmit)\b|\bpoll (?:\w+ )?(?:about )?every\b|\b(?:then|and|:) call\b|(?:^|[.:;]\s+)(?:call|pass|use|set|check)\s|\bkeep paging\b/im;

test("the rewritten tools and the server instructions describe, without giving the model orders", async () => {
  const tools = await listTools(true);
  for (const name of DESCRIBES_ONLY) {
    const tool = tools.find((t) => t.name === name);
    assert.ok(tool, `${name} is not advertised`);
    assert.doesNotMatch(tool.description ?? "", DIRECTIVE, name);
  }
  assert.doesNotMatch(INSTRUCTIONS, DIRECTIVE);
});

test("prepare_domain says what its two monthly limits mean", async () => {
  const prepare = (await listTools(true)).find((t) => t.name === "prepare_domain");
  assert.match(prepare?.description ?? "", /out_of_allowance means/);
  assert.match(prepare?.description ?? "", /domain_rejection_limit means/);
});

// Registries score a description under 30 characters as missing.
for (const hosted of [false, true]) {
  test(`every tool description is at least 30 characters (hosted=${hosted})`, async () => {
    const short = (await listTools(hosted)).filter((t) => (t.description ?? "").length < 30).map((t) => t.name);
    assert.deepEqual(short, []);
  });
}

// Extract maps a page type better from several pages of that type, so agents are asked for
// more than one, without the schema refusing a single URL.
test("prepare_domain says 3 or more example URLs of the same page type give the best results, and still accepts one", async () => {
  const prepare = (await listTools(false)).find((t) => t.name === "prepare_domain");
  assert.ok(prepare, "prepare_domain is not advertised");
  const guidance = /One\s+works;\s+3\s+or\s+more\s+of\s+the\s+same\s+page\s+type\s+give\s+the\s+best\s+results/;
  assert.match(prepare.description ?? "", guidance);
  assert.match(prepare.description ?? "", /give\s+the\s+best\s+results,\s+up\s+to\s+5/);
  assert.match(prepare.description ?? "", /3\s+product\s+pages\s+\+\s+2\s+search-result\s+pages/);
  assert.doesNotMatch(prepare.description ?? "", /one\s+per\s+page\s+kind|at\s+least\s+3/);
  const exampleUrls = (prepare.inputSchema?.properties ?? {}).example_urls as {
    description?: string;
    minItems?: number;
    maxItems?: number;
  };
  assert.match(exampleUrls.description ?? "", guidance);
  assert.equal(exampleUrls.minItems, 1);
  assert.equal(exampleUrls.maxItems, 5);
});
