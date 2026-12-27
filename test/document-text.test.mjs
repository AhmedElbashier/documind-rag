// Run with `npm test` (node --test; Node >= 22.18 strips the TS types natively).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hasUsableDocumentText,
  isEmbeddableChunkContent,
  filterEmbeddableChunks,
  joinPageTexts,
} from "../src/lib/document-text.ts";

test("hasUsableDocumentText rejects empty and whitespace-only extracts", () => {
  assert.equal(hasUsableDocumentText(""), false);
  assert.equal(hasUsableDocumentText("   "), false);
  assert.equal(hasUsableDocumentText("\n\t\n"), false);
  // Joining empty pages produces a truthy "\n\n" that used to pass `if (!text)`.
  const joinedEmptyPages = joinPageTexts(["", ""]);
  assert.equal(joinedEmptyPages, "\n\n");
  assert.equal(Boolean(joinedEmptyPages), true, "old `if (!text)` guard would accept this");
  assert.equal(hasUsableDocumentText(joinedEmptyPages), false);
  assert.equal(hasUsableDocumentText(joinPageTexts(["", "  ", "\n"])), false);
});

test("hasUsableDocumentText accepts real document text", () => {
  assert.equal(hasUsableDocumentText("Hello"), true);
  assert.equal(hasUsableDocumentText("  Hello world  "), true);
  assert.equal(hasUsableDocumentText(joinPageTexts(["", "Page two content"])), true);
});

test("filterEmbeddableChunks drops whitespace-only chunks", () => {
  const chunks = [
    { pageContent: "  ", metadata: { loc: { pageNumber: 1 } } },
    { pageContent: "Actual content", metadata: { loc: { pageNumber: 2 } } },
    { pageContent: "\n\n", metadata: { loc: { pageNumber: 3 } } },
    { pageContent: "", metadata: { loc: { pageNumber: 4 } } },
  ];
  const kept = filterEmbeddableChunks(chunks);
  assert.equal(kept.length, 1);
  assert.equal(kept[0].pageContent, "Actual content");
  assert.equal(kept[0].metadata.loc.pageNumber, 2);
});

test("isEmbeddableChunkContent matches trim semantics", () => {
  assert.equal(isEmbeddableChunkContent(""), false);
  assert.equal(isEmbeddableChunkContent(" \t "), false);
  assert.equal(isEmbeddableChunkContent("x"), true);
});
