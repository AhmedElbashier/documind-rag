/**
 * Pure helpers for PDF extract + chunk prep used by processPDFAction.
 *
 * WebPDFLoader returns one Document per page. Joining empty pages yields a
 * truthy string like "\n\n", so a bare `if (!fullText)` check lets blank PDFs
 * through, and RecursiveCharacterTextSplitter can still emit whitespace-only
 * chunks that waste embedding calls and pollute retrieval.
 */

/** True when extracted PDF text has at least one non-whitespace character. */
export function hasUsableDocumentText(text: string): boolean {
  return text.trim().length > 0;
}

/** True when a chunk is worth embedding (not empty / whitespace-only). */
export function isEmbeddableChunkContent(content: string): boolean {
  return content.trim().length > 0;
}

/** Drop chunks that would waste embedding API calls and pollute retrieval. */
export function filterEmbeddableChunks<T extends { pageContent: string }>(
  chunks: T[],
): T[] {
  return chunks.filter((c) => isEmbeddableChunkContent(c.pageContent));
}

/**
 * Join per-page extracts the same way processPDFAction stores `documents.content`.
 * Exposed so callers and tests share one definition of "full document text".
 */
export function joinPageTexts(pageTexts: string[]): string {
  return pageTexts.join("\n\n");
}
