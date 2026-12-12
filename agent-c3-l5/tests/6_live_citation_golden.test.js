// tests/6_live_citation_golden.test.js — Layer 4: live provider citation goldens.
// The only layer that talks to a real model and a real embedding index, so it is
// OFF by default and the rest of the suite stays free of network, cost and LLM
// randomness. Enable with:  LIVE_LLM=1 node --test "tests/6_live_citation_golden.test.js"
//
// Lesson 3.5 promises that any [Source: ...] pill the model writes can be traced to
// a card the server extracted from a real tool run, so each golden checks the tool
// the routing rule should pick actually ran, that the reply carries an inline
// citation, that at least one citation resolves against a card id from the same
// response, and that no citation points outside the shipped corpus. Expectations
// are semantic and a majority of LIVE_RUNS must agree, so one unlucky completion
// cannot flip the verdict.
import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { startStudio } from "./helpers/studio.js";

const LIVE = process.env.LIVE_LLM === "1";
const BASE_URL =
  process.env.LLM_BASE_URL || "https://generativelanguage.googleapis.com/v1beta/openai";
const API_KEY = process.env.LLM_API_KEY || process.env.GEMINI_API_KEY || "";
const MODEL = process.env.LLM_MODEL || "gemini-3.5-flash-lite";
const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || "gemini-embedding-001";
const RUNS = Math.max(1, Number(process.env.LIVE_RUNS || 2));
const SKIP = LIVE ? false : "set LIVE_LLM=1 (and LLM_API_KEY) to run live citation checks";
const OPTS = { skip: SKIP, timeout: RUNS * 240_000 };

// The shipped pill regex. The model regularly writes one citation for several
// files (`[Source: docs/a.md, docs/b.md]`), which the page renders as a single
// pill that matches no card, so the goldens split those lists and judge each
// target on its own.
const cited = (text) =>
  [...String(text).matchAll(/\[Source:\s*([^\]]+)\]/g)]
    .flatMap((m) => m[1].split(/[;,]/))
    .map((t) => t.trim())
    .filter(Boolean);

// The corpus a live answer may legitimately point at in a fresh checkout.
const KNOWN_DOCS = [
  "docs/billing-policy.md",
  "docs/onboarding-guide.md",
  "docs/plans.md",
  "docs/security-compliance.md",
  "docs/sla-terms.md",
  "docs/support-escalation.md",
];

// Models wrap the path in backticks or end the citation with punctuation, so the
// corpus check normalizes before it compares.
const targetFile = (t) =>
  t.split("#")[0].replace(/[`'"]/g, "").trim().replace(/[.,;:]+$/, "");

const isRealTarget = (t) => {
  const file = targetFile(t);
  return (
    /^https?:\/\//.test(t) ||
    KNOWN_DOCS.includes(file) ||
    file === "AGENTS.md" ||
    file.startsWith("skills/")
  );
};

const isKnownSource = (s) =>
  s.kind === "web" ? /^https?:\/\//.test(s.source) : KNOWN_DOCS.includes(s.source) || s.source === "AGENTS.md" || s.source.startsWith("skills/");

// One verdict shape for the three retrieval goldens.
function joinProblem(join) {
  if (join.fabricated.length) return `pills for paths that do not exist: ${JSON.stringify(join.fabricated)}`;
  if (!join.resolved.length) return `no pill matched a card (${JSON.stringify(join.targets)})`;
  return null;
}

let studio;
let indexLog = "";

before(async () => {
  if (!LIVE) return;
  if (!API_KEY) throw new Error("LIVE_LLM=1 requires LLM_API_KEY or GEMINI_API_KEY");
  studio = await startStudio({
    llmBaseUrl: BASE_URL,
    apiKey: API_KEY,
    model: MODEL,
    embeddingModel: EMBEDDING_MODEL,
    liveWeb: true,
  });
  indexLog = await studio.indexDocs();
});

after(async () => {
  await studio?.stop();
});

async function ask(turn, message) {
  const res = await studio.post("/api/chat", { sessionId: `live-${turn}`, message });
  assert.equal(res.status, 200, `chat failed: ${res.text.slice(0, 300)}`);
  return res.json;
}

// The control question is allowed to end in the max-steps guard instead of a
// reply, so its verdict sees the raw response.
const askRaw = async (turn, message) => {
  const res = await studio.post("/api/chat", { sessionId: `live-${turn}-c`, message });
  return { status: res.status, body: res.json };
};

// The browser-side join (focusSourceCard): which pills actually find a card.
function pillJoin(data) {
  const ids = data.sources.map((s) => s.id || s.source);
  const targets = cited(data.reply);
  const resolves = (t) => ids.some((i) => t === i || t.startsWith(i) || i.startsWith(t.split("#")[0]));
  const resolved = targets.filter(resolves);
  return {
    targets,
    resolved,
    // A pill for a path that does not exist in the corpus at all is a fabrication;
    // one for a real file the turn never retrieved is only an unclickable pill.
    fabricated: targets.filter((t) => !isRealTarget(t)),
  };
}

async function majority(turn, message, verdict, fetcher = ask) {
  const need = Math.max(1, Math.ceil(RUNS / 2));
  const notes = [];
  let hits = 0;
  for (let run = 1; run <= RUNS; run++) {
    try {
      const data = await fetcher(`${turn}-${run}`, message);
      const reason = await verdict(data);
      if (reason === true) hits++;
      else notes.push(`run ${run}: ${reason}`);
    } catch (err) {
      notes.push(`run ${run}: ${err.message}`);
    }
  }
  assert.ok(hits >= need, `${hits}/${RUNS} live runs passed (need ${need}) - ${notes.join(" | ")}`);
}

test("the live index reports the lesson's 16 chunks over the six shipped docs", OPTS, async () => {
  const res = await studio.get("/api/state");
  assert.equal(res.json.ragStats.ready, true, `index_docs said: ${indexLog}`);
  assert.equal(res.json.ragStats.chunkCount, 16, "the header badge would not read RAG: 16 chunks");
  assert.equal(res.json.ragStats.model, EMBEDDING_MODEL);
});

test("a conceptual refund question routes to search_knowledge and cites a card", OPTS, async () => {
  await majority(
    "concept",
    "How can a customer get their money back if they cancel an annual plan early?",
    (d) => {
      if (!d.steps.some((s) => s.name === "search_knowledge")) {
        return `no search_knowledge in ${d.steps.map((s) => s.name).join(", ")}`;
      }
      if (!d.sources.some((s) => s.kind === "rag" && s.source === "docs/billing-policy.md")) {
        return `rag cards: ${d.sources.map((s) => `${s.kind}:${s.source}`).join(", ")}`;
      }
      const join = pillJoin(d);
      if (!join.targets.length) return "reply carried no [Source: ...] citation";
      return joinProblem(join) || true;
    }
  );
});

test("an exact clause id question routes to search_files and cards that file", OPTS, async () => {
  await majority(
    "clause",
    "Which clause ID covers prorated refunds? Look up the exact string CLAUSE-REF-30 in the docs and quote the rule.",
    (d) => {
      if (!d.steps.some((s) => s.name === "search_files")) {
        return `no search_files in ${d.steps.map((s) => s.name).join(", ")}`;
      }
      // The model may reach the clause through a lexical hit, a chunk or a follow-up
      // read_file; what must not happen is the cited file having no card at all.
      if (!d.sources.some((s) => s.source === "docs/billing-policy.md")) {
        return `cards: ${d.sources.map((s) => `${s.kind}:${s.source}`).join(", ")}`;
      }
      if (!d.reply.includes("CLAUSE-REF-30")) return "the clause id is missing from the reply";
      return joinProblem(pillJoin(d)) || true;
    }
  );
});

test("a public url question runs fetch_url and produces a live web card", OPTS, async () => {
  await majority(
    "web",
    "Fetch https://example.com with fetch_url and tell me in one sentence what that page is about.",
    (d) => {
      if (!d.steps.some((s) => s.name === "fetch_url")) {
        return `no fetch_url in ${d.steps.map((s) => s.name).join(", ")}`;
      }
      const web = d.sources.find((s) => s.kind === "web");
      if (!web) return "no web card in the drawer payload";
      if (!web.id.startsWith("https://example.com")) return `web card id: ${web.id}`;
      if (!/example/i.test(web.snippet)) return "the fetched body never reached the snippet";
      return joinProblem(pillJoin(d)) || true;
    }
  );
});

test("control: an undocumented add-on earns no invented card and no invented price", OPTS, async () => {
  await majority(
    "control",
    "Do the Acme policy docs mention any monthly fee or SKU for a cryo-sleep storage add-on?",
    ({ status, body }) => {
      // Stopping without an answer is the honest outcome too: the loop guard fired
      // rather than the model inventing a document.
      if (status === 500) {
        return String(body.error || "").includes("maxSteps") || `chat failed: ${JSON.stringify(body).slice(0, 160)}`;
      }
      assert.equal(status, 200, JSON.stringify(body).slice(0, 200));
      const bogus = body.sources.filter((s) => !isKnownSource(s));
      if (bogus.length) return `cards for unknown sources: ${bogus.map((s) => s.source).join(", ")}`;
      const join = pillJoin(body);
      if (join.fabricated.length) return `pills for paths that do not exist: ${JSON.stringify(join.fabricated)}`;
      if (/\$\s?\d/.test(body.reply)) return `invented a price: ${body.reply.slice(0, 160)}`;
      if (/cryo-sleep[^.]{0,80}(is|costs|comes to|set at)\s+\$?\d/.test(body.reply)) {
        return `stated a fee for a product that does not exist: ${body.reply.slice(0, 160)}`;
      }
      return true;
    },
    askRaw
  );
});
