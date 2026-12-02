# Agent Class 3 · Lesson 3.2 — Document Chunking & Vector Embeddings

Extends `agent-c3-l1` with overlapping document chunking (`src/rag.js`), OpenAI-compatible vector embeddings (`embedTexts` in `src/llm.js`), and a local indexer (`npm run index-docs`) saving inspectable vectors to `.agent/rag_index.json`.

```bash
cp .env.example .env
# Add your LLM_API_KEY in .env
npm run index-docs
```
