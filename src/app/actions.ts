"use server";

import { supabaseAdmin } from "@/lib/supabase-admin";
import {
  filterEmbeddableChunks,
  hasUsableDocumentText,
  joinPageTexts,
} from "@/lib/document-text";
import { embedText, toPgVector } from "@/lib/embeddings";
import { WebPDFLoader } from "@langchain/community/document_loaders/web/pdf";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";

export async function processPDFAction(formData: FormData) {
  try {
    const file = formData.get("file") as File;
    if (!file) {
      throw new Error("No file uploaded");
    }

    if (file.type !== "application/pdf") {
      throw new Error("Only PDF files are supported");
    }

    // 1. Extract + chunk first so blank/whitespace-only PDFs fail before Storage/DB writes.
    // WebPDFLoader returns one Document per page. Joining empty pages yields "\n\n",
    // which is truthy and used to slip past a bare `if (!fullTextContext)` guard.
    const loader = new WebPDFLoader(file);
    const rawDocs = await loader.load();
    const fullTextContext = joinPageTexts(rawDocs.map((doc) => doc.pageContent));
    if (!hasUsableDocumentText(fullTextContext)) {
      throw new Error("Could not extract any text from the PDF.");
    }

    const splitter = new RecursiveCharacterTextSplitter({
      chunkSize: 1000,
      chunkOverlap: 200,
    });
    // Retain page metadata; drop whitespace-only chunks that would waste embeddings.
    const chunks = filterEmbeddableChunks(await splitter.splitDocuments(rawDocs));
    if (chunks.length === 0) {
      throw new Error("Could not extract any text from the PDF.");
    }

    // 2. Ensure storage bucket exists, then upload file
    const { data: buckets } = await supabaseAdmin.storage.listBuckets();
    const bucketExists = buckets?.some((b) => b.name === "documents");
    if (!bucketExists) {
      const { error: bucketError } = await supabaseAdmin.storage.createBucket("documents", { public: true });
      if (bucketError) throw new Error(`Failed to create storage bucket: ${bucketError.message}`);
    }

    const uniqueFileName = `${Date.now()}-${file.name}`;
    const { data: uploadData, error: uploadError } = await supabaseAdmin.storage
      .from("documents")
      .upload(uniqueFileName, file, { cacheControl: "3600", upsert: false });

    if (uploadError) {
      throw new Error(`Storage upload error: ${uploadError.message}`);
    }

    const { data: publicUrlData } = supabaseAdmin.storage
      .from("documents")
      .getPublicUrl(uploadData.path);
    const fileUrl = publicUrlData.publicUrl;

    // 3. Store document in Supabase
    const { data: document, error: docError } = await supabaseAdmin
      .from("documents")
      .insert({
        file_name: file.name,
        file_url: fileUrl,
        content: fullTextContext,
      })
      .select("id")
      .single();

    if (docError || !document) {
      throw new Error(`Document DB insert error: ${docError?.message}`);
    }

    const documentId = document.id;

    // 4. Store embeddings in vector DB
    for (const chunk of chunks) {
      // Same model + dimension as the query side (see src/lib/embeddings.ts)
      const embedding = await embedText(chunk.pageContent, "RETRIEVAL_DOCUMENT");

      // Store in pgvector natively, ensuring we include page metadata (loc.pageNumber)
      const { error: embedError } = await supabaseAdmin
        .from("embeddings")
        .insert({
          document_id: documentId,
          content: chunk.pageContent,
          metadata: chunk.metadata,
          embedding: toPgVector(embedding),
        });

      if (embedError) {
        console.error("Error inserting embedding chunk:", embedError.message);
      }
    }

    return {
      success: true,
      message: "PDF beautifully processed and intelligently embedded!",
      documentId,
    };
  } catch (error: any) {
    console.error("Action error:", error);
    return {
      success: false,
      message: error.message || "An unexpected error occurred during processing.",
    };
  }
}

export async function fetchDocumentsAction() {
  const { data, error } = await supabaseAdmin
    .from("documents")
    .select("id, file_name, file_url, created_at, content")
    .order("created_at", { ascending: false });
  if (error) return { documents: [], error: error.message };
  return {
    documents: (data ?? []).map((d) => ({
      id: d.id as string,
      file_name: d.file_name as string,
      file_url: d.file_url as string,
      created_at: d.created_at as string,
      word_count: (d.content as string).trim().split(/\s+/).length,
    })),
    error: null,
  };
}

export async function deleteDocumentAction(id: string) {
  // Delete embeddings (cascade should handle it, but be explicit)
  await supabaseAdmin.from("embeddings").delete().eq("document_id", id);

  // Delete storage file
  const { data: doc } = await supabaseAdmin
    .from("documents")
    .select("file_url")
    .eq("id", id)
    .single();

  if (doc?.file_url) {
    const url = new URL(doc.file_url);
    const storagePath = url.pathname.split("/object/public/documents/")[1];
    if (storagePath) {
      await supabaseAdmin.storage.from("documents").remove([decodeURIComponent(storagePath)]);
    }
  }

  const { error } = await supabaseAdmin.from("documents").delete().eq("id", id);
  if (error) return { success: false, error: error.message };
  return { success: true };
}
