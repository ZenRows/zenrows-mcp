import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { harness, type ToolResult } from "./helpers/fetch-harness.ts";

/** Runs a click that fails, then a hover that would succeed, and records which requests were sent. */
async function failThenHover(t: TestContext, options: Record<string, unknown>) {
  const sent: string[] = [];
  const { client } = await harness(t, (url) => {
    sent.push(new URL(url).pathname);
    return sent.length === 1
      ? Response.json({ error: "element not found" }, { status: 404 })
      : Response.json({ ok: true });
  });
  const out = (await client.callTool({
    name: "browser_batch",
    arguments: {
      session_id: "s1",
      actions: [
        { type: "click", selector: "#missing" },
        { type: "hover", selector: "#next" },
      ],
      ...options,
    },
  })) as ToolResult;
  return { sent, isError: out.isError, body: JSON.parse(out.content[0]!.text) };
}

const failed = { step: 0, type: "click", error: "element not found" };

// Clients that send null for an unset parameter must get the default, as if they had left it out.
for (const [name, options] of [
  ["left out", {}],
  ["null", { stop_on_error: null }],
  ["true", { stop_on_error: true }],
] as const) {
  test(`browser_batch stops at the first failed action when stop_on_error is ${name}`, async (t) => {
    const { sent, isError, body } = await failThenHover(t, options);
    assert.deepEqual(sent, ["/browser/sessions/s1/click"]);
    assert.equal(isError, true);
    assert.deepEqual(body, { completed: 0, total: 2, results: [failed] });
  });
}

test("browser_batch runs the remaining actions when stop_on_error is false", async (t) => {
  const { sent, isError, body } = await failThenHover(t, { stop_on_error: false });
  assert.deepEqual(sent, ["/browser/sessions/s1/click", "/browser/sessions/s1/hover"]);
  assert.equal(isError, undefined);
  assert.equal(body.completed, 2);
  assert.deepEqual(body.results[0], failed);
  assert.equal(body.results[1].error, undefined);
});
