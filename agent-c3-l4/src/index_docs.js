// src/index_docs.js
import { buildRagIndex } from "./rag.js";

async function main() {
  console.log("Indexing documents in docs/ into .agent/rag_index.json...");
  const index = await buildRagIndex();
  console.log(
    `Indexed ${index.fileCount} files into ${index.chunkCount} chunks ` +
      `(${index.dimensions} dims via ${index.model}).`
  );
}

main().catch((err) => {
  console.error("Indexing failed:", err.message);
  process.exit(1);
});
