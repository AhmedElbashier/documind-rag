// Run with `npm test` (node --test; Node >= 22.18 strips the TS types natively).
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseChatRequest, getMessageText, MAX_QUERY_CHARS } from "../src/lib/chat-request.ts";

const DOC = "3f2b8a6c-1d4e-4c7a-9b0e-5a6f7c8d9e01";
const userMsg = (text) => ({ id: "u1", role: "user", parts: [{ type: "text", text }] });
const post = (body) =>
  new Request("http://localhost/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

test("accepts the body DefaultChatTransport sends", async () => {
  const welcome = { id: "sys-1", role: "assistant", parts: [{ type: "text", text: "Hi!" }] };
  const r = await parseChatRequest(
    post({ id: "chat1", trigger: "submit-message", documentId: DOC, messages: [welcome, userMsg("What is on page 4?")] }),
  );
  assert.equal(r.ok, true);
  assert.equal(r.value.documentId, DOC);
  assert.equal(r.value.query, "What is on page 4?");
  assert.equal(r.value.messages.length, 2);
});

test("malformed JSON is a 400, not a thrown SyntaxError", async () => {
  assert.deepEqual(await parseChatRequest(post("{not json")), {
    ok: false,
    status: 400,
    error: "Request body must be JSON",
  });
  assert.equal((await parseChatRequest(post("[]"))).status, 400);
  assert.equal((await parseChatRequest(post("null"))).status, 400);
});

test("documentId must be a UUID string", async () => {
  for (const documentId of [undefined, "", "abc", 123, "3f2b8a6c-1d4e-4c7a-9b0e-5a6f7c8d9e01' or 1=1"]) {
    const r = await parseChatRequest(post({ documentId, messages: [userMsg("hi")] }));
    assert.equal(r.ok, false, String(documentId));
    assert.equal(r.status, 400);
  }
  const upper = await parseChatRequest(post({ documentId: DOC.toUpperCase(), messages: [userMsg("hi")] }));
  assert.equal(upper.ok, true);
});

test("needs a non-empty user question as the last message", async () => {
  const cases = [
    { messages: undefined },
    { messages: [] },
    { messages: [{ id: "a", role: "assistant", parts: [{ type: "text", text: "hello" }] }] },
    { messages: [userMsg("   ")] },
    { messages: [{ id: "u", role: "user", parts: [{ type: "file", url: "x" }] }] },
    { messages: [userMsg("x".repeat(MAX_QUERY_CHARS + 1))] },
  ];
  for (const c of cases) {
    const r = await parseChatRequest(post({ documentId: DOC, ...c }));
    assert.equal(r.ok, false, JSON.stringify(c).slice(0, 80));
    assert.equal(r.status, 400);
  }
});

test("getMessageText reads parts and the legacy content field", () => {
  assert.equal(
    getMessageText({ parts: [{ type: "text", text: "a" }, { type: "reasoning", text: "skip" }, null, { type: "text", text: "b" }] }),
    "ab",
  );
  assert.equal(getMessageText({ content: "legacy" }), "legacy");
  assert.equal(getMessageText(undefined), "");
  assert.equal(getMessageText("str"), "");
});
