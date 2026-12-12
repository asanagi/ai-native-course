// tests/3_page_render.test.js  (Layer 3 — public/index.html's own script, run verbatim)
// The page is the other half of the lesson, and its behaviour is fully determined by the shape of
// the /api/chat body. helpers/page.js gives the inline script a small DOM and a fake fetch, so each
// test below reads exactly the boxes a reader would see on screen for that response.
import test from "node:test";
import assert from "node:assert/strict";
import { readShipped } from "./helpers/workspace.js";
import { loadPage, fetching, boxes, flush } from "./helpers/page.js";

const HTML = await readShipped("public/index.html");
const submitEvent = () => {
  const evt = { defaultPrevented: false };
  evt.preventDefault = () => (evt.defaultPrevented = true);
  return evt;
};

// Boots the page with canned responses and a filled-in prompt, then clicks send.
async function send(replies, message = "what is in src?") {
  const impl = fetching(...replies);
  const doc = loadPage(HTML, impl);
  doc.byId.get("promptInput").value = message;
  const evt = submitEvent();
  await doc.byId.get("chatForm").dispatch("submit", evt);
  return { doc, impl, evt, settled: () => flush(40) };
}

test("the page wires up the four hooks its script depends on", () => {
  for (const id of ["log", "chatForm", "promptInput", "resetBtn"]) {
    assert.ok(HTML.includes(`id="${id}"`), id);
  }
  assert.ok(HTML.includes("<title>Local Agent Studio</title>"));
  assert.ok(HTML.includes("<h1>Local Agent Studio (Node.js + HTTP)</h1>"));
  assert.ok(HTML.includes('placeholder="Ask the agent to inspect files or check local time..."'));
});

test("an empty prompt does nothing at all", async () => {
  const impl = fetching({ steps: [], reply: "never" });
  const doc = loadPage(HTML, impl);
  doc.byId.get("promptInput").value = "   ";
  await doc.byId.get("chatForm").dispatch("submit", submitEvent());
  assert.deepEqual(boxes(doc), []);
  assert.deepEqual(impl.calls, []);
});

test("the submit is handled in page, not as a form navigation", async () => {
  const { evt } = await send([{ steps: [], reply: "ok" }]);
  assert.equal(evt.defaultPrevented, true);
});

test("the prompt goes out as a query string and the box clears immediately", async () => {
  const { doc, impl, settled } = await send([{ steps: [], reply: "ok" }], "list src/ and read it");
  await settled();
  assert.deepEqual(impl.calls.map((c) => c.url), ["/api/chat?message=list%20src%2F%20and%20read%20it"]);
  assert.equal(doc.byId.get("promptInput").value, "");
});

test("while the agent runs, the only thing on screen is the placeholder note", async () => {
  // The claim under test is the page's "intermediate cards appear" wording: nothing trickles in,
  // because the whole steps array arrives with the response.
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const impl = fetching(gate.then(() => ({ steps: [{ name: "list_dir", args: "{}", output: "a.js" }], reply: "done" })));
  const doc = loadPage(HTML, impl);
  doc.byId.get("promptInput").value = "go";
  await doc.byId.get("chatForm").dispatch("submit", submitEvent());
  assert.deepEqual(boxes(doc), [
    { cls: "msg user", text: "go" },
    { cls: "tool", text: "Running agent tools..." },
  ]);
  release();
  await flush(40);
  assert.deepEqual(boxes(doc).map((b) => b.text), ["go", "Tool: list_dir({})\nResult: a.js", "done"]);
});

test("a clean turn renders user card, tool cards, then the answer, in that order", async () => {
  const { doc, settled } = await send([
    {
      steps: [
        { name: "list_dir", args: '{"path":"src"}', output: "agent.js\ncli.js\nllm.js" },
        { name: "read_file", args: '{"path":"src/server.js"}', output: "import http from \"node:http\";" },
      ],
      reply: "The bridge maps onEvent to steps.",
    },
  ]);
  await settled();
  assert.deepEqual(boxes(doc), [
    { cls: "msg user", text: "what is in src?" },
    { cls: "tool", text: 'Tool: list_dir({"path":"src"})\nResult: agent.js\ncli.js\nllm.js' },
    { cls: "tool", text: 'Tool: read_file({"path":"src/server.js"})\nResult: import http from "node:http";' },
    { cls: "msg assistant", text: "The bridge maps onEvent to steps." },
  ]);
});

test("the labels inside a tool card are real <strong> elements, not part of the text", async () => {
  const { doc, settled } = await send([{ steps: [{ name: "get_local_time", args: "{}", output: "2026-12-09T10:00:00.000Z" }], reply: "here" }]);
  await settled();
  const card = doc.byId.get("log").children[1];
  assert.deepEqual(card.children.map((c) => [c.nodeType, c.tagName || "text", c.textContent]), [
    [1, "STRONG", "Tool: "],
    [3, "text", "get_local_time({})"],
    [1, "STRONG", "\nResult: "],
    [3, "text", "2026-12-09T10:00:00.000Z"],
  ]);
});

test("the status note is removed the moment the answer lands", async () => {
  const { doc, settled } = await send([{ steps: [], reply: "quiet" }]);
  await settled();
  assert.equal(boxes(doc).some((b) => b.text === "Running agent tools..."), false);
  assert.equal(doc.byId.get("log").children.length, 2);
});

test("an observation longer than 240 characters is cut with an ellipsis", async () => {
  const long = "x".repeat(300);
  const exact = "y".repeat(240);
  const { doc, settled } = await send([
    {
      steps: [
        { name: "read_file", args: '{"path":"big.txt"}', output: long },
        { name: "read_file", args: '{"path":"fit.txt"}', output: exact },
      ],
      reply: "cut",
    },
  ]);
  await settled();
  const [first, second] = boxes(doc).slice(1, 3);
  assert.equal(first.text.slice(first.text.indexOf("Result: ") + 8).length, 243);
  assert.ok(first.text.endsWith("..."), first.text.slice(-20));
  assert.ok(!second.text.endsWith("..."), second.text.slice(-20));
  assert.ok(!first.text.includes("x".repeat(241)), "no more than 240 characters ship");
});

test("an API error becomes a tool card, and no assistant bubble is added", async () => {
  const { doc, settled } = await send([{ status: 400, statusText: "Bad Request", body: { error: "Message is required" } }]);
  await settled();
  assert.deepEqual(boxes(doc), [
    { cls: "msg user", text: "what is in src?" },
    { cls: "tool", text: "Error: Message is required" },
  ]);
});

test("a 500 from the agent loop surfaces its message, not a stack", async () => {
  const { doc, settled } = await send([{ status: 500, body: { error: "Agent reached maxSteps (8) without a final answer." } }]);
  await settled();
  assert.equal(boxes(doc)[1].text, "Error: Agent reached maxSteps (8) without a final answer.");
});

test("PIN: a non-JSON body is reported as a parser error, hiding whatever the server said", async () => {
  // res.json() runs before res.ok is checked, so the 404 tail's plain "Not Found" never reaches the
  // reader - they get a SyntaxError about the token N instead.
  const { doc, settled } = await send([{ status: 404, statusText: "Not Found", body: "Not Found" }]);
  await settled();
  const card = boxes(doc)[1];
  assert.equal(card.cls, "tool");
  assert.match(card.text, /^Error: /, card.text);
  assert.ok(card.text.includes("Not Found") === false || card.text.includes("is not valid JSON"), card.text);
  assert.ok(!card.text.startsWith("Error: Not Found"), card.text);
});

test("PIN: a transport failure reuses the status card instead of adding one, unlike an API error", async () => {
  const { doc, settled } = await send([TypeError("Failed to fetch")]);
  await settled();
  assert.deepEqual(boxes(doc), [
    { cls: "msg user", text: "what is in src?" },
    { cls: "tool", text: "Error: Failed to fetch" },
  ]);
});

test("model output can never become markup - the page only ever writes textContent", async () => {
  const evil = '<img src=x onerror="alert(1)">';
  const { doc, settled } = await send([{ steps: [{ name: "read_file", args: evil, output: evil }], reply: evil }]);
  await settled();
  assert.ok(!HTML.includes("innerHTML"), "no markup sink in the source");
  assert.ok(!HTML.includes("insertAdjacentHTML") && !HTML.includes("outerHTML"), "no other sink");
  for (const box of doc.byId.get("log").children) {
    assert.ok(box.children.every((c) => c.nodeType === 3 || c.tagName === "STRONG"), box.textContent);
  }
  assert.equal(boxes(doc)[2].text, evil, "the answer is shown verbatim as text");
});

test("reset clears the log and posts to /api/reset", async () => {
  const impl = fetching({ steps: [], reply: "one" }, { ok: true });
  const doc = loadPage(HTML, impl);
  doc.byId.get("promptInput").value = "hello";
  await doc.byId.get("chatForm").dispatch("submit", submitEvent());
  await flush(40);
  assert.equal(doc.byId.get("log").children.length, 2);

  await doc.byId.get("resetBtn").dispatch("click");
  assert.deepEqual(
    impl.calls.map((c) => [c.url, c.init ? c.init.method : null]),
    [["/api/chat?message=hello", null], ["/api/reset", "POST"]]
  );
  assert.deepEqual(boxes(doc), []);
});

test("PIN: nothing disables the form while a turn is running, so a second send interleaves", async () => {
  // Both requests share one server-side transcript, so an impatient reader produces a scrambled
  // conversation; the page gives no signal that a turn is already in flight.
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const impl = fetching(gate.then(() => ({ steps: [], reply: "first" })), gate.then(() => ({ steps: [], reply: "second" })));
  const doc = loadPage(HTML, impl);
  doc.byId.get("promptInput").value = "first";
  await doc.byId.get("chatForm").dispatch("submit", submitEvent());
  doc.byId.get("promptInput").value = "second go";
  await doc.byId.get("chatForm").dispatch("submit", submitEvent());
  assert.deepEqual(boxes(doc).map((b) => b.cls), ["msg user", "tool", "msg user", "tool"]);
  release();
  await flush(60);
  assert.equal(impl.calls.length, 2, "two /api/chat requests were made");
  assert.deepEqual(boxes(doc).filter((b) => b.cls === "msg assistant").map((b) => b.text).sort(), ["first", "second"]);
});
