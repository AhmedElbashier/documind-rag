import type { UIMessage } from "ai";

/** documents.id is a Postgres UUID (see supabase_schema.sql). */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Longest question we embed and send to the model. */
export const MAX_QUERY_CHARS = 4000;

export type ChatRequest = {
  documentId: string;
  messages: UIMessage[];
  /** Text of the last (user) message, used for retrieval. */
  query: string;
};

export type ChatRequestResult =
  | { ok: true; value: ChatRequest }
  | { ok: false; status: 400; error: string };

/** Read text from an AI SDK UI message (`parts`) or a legacy `{ content }` payload. */
export function getMessageText(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const parts = (message as { parts?: unknown }).parts;
  if (Array.isArray(parts)) {
    return parts
      .filter(
        (p): p is { type: "text"; text: string } =>
          p != null && p.type === "text" && typeof p.text === "string",
      )
      .map((p) => p.text)
      .join("");
  }
  const content = (message as { content?: unknown }).content;
  return typeof content === "string" ? content : "";
}

const fail = (error: string): ChatRequestResult => ({ ok: false, status: 400, error });

/**
 * Validate the body sent by useChat's DefaultChatTransport:
 * `{ id, messages, trigger, documentId }`.
 *
 * Everything here used to surface as a 500: malformed JSON threw in
 * req.json(), and a documentId that is not a UUID only failed inside
 * match_embeddings ("invalid input syntax for type uuid").
 */
export async function parseChatRequest(req: Request): Promise<ChatRequestResult> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return fail("Request body must be JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return fail("Request body must be a JSON object");
  }

  const { documentId, messages } = body as { documentId?: unknown; messages?: unknown };

  if (typeof documentId !== "string" || !UUID_RE.test(documentId)) {
    return fail("documentId must be a document UUID");
  }
  if (!Array.isArray(messages) || messages.length === 0) {
    return fail("messages are required");
  }

  const last = messages[messages.length - 1] as { role?: unknown };
  if (last?.role !== "user") {
    return fail("The last message must be from the user");
  }

  const query = getMessageText(last);
  if (!query.trim()) {
    return fail("A text message is required");
  }
  if (query.length > MAX_QUERY_CHARS) {
    return fail(`Message is too long (max ${MAX_QUERY_CHARS} characters)`);
  }

  return { ok: true, value: { documentId, messages: messages as UIMessage[], query } };
}
