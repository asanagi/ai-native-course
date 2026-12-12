// tests/helpers/page.js
// A DOM thin enough to run public/index.html's <script> verbatim: id lookup, createElement /
// createTextNode, the append/remove/replaceChildren calls the page makes, and textContent with
// real concatenation semantics. No browser, no dependencies - enough to prove what a reader's
// screen would actually show for a given /api/chat response.
class TextNode {
  constructor(text) {
    this.nodeType = 3;
    this.text = String(text);
    this.parentNode = null;
  }
  get textContent() {
    return this.text;
  }
}

class Element {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.children = [];
    this.className = "";
    this.id = "";
    this.value = "";
    this.scrollTop = 0;
    this.scrollHeight = 0;
    this.listeners = {};
    this.parentNode = null;
  }
  get textContent() {
    return this.children.map((c) => c.textContent).join("");
  }
  set textContent(next) {
    this.children = next === "" || next === null || next === undefined ? [] : [new TextNode(next)];
  }
  appendChild(node) {
    node.parentNode = this;
    this.children.push(node);
    return node;
  }
  append(...nodes) {
    for (const n of nodes) this.appendChild(n);
  }
  replaceChildren() {
    this.children = [];
  }
  remove() {
    if (this.parentNode) this.parentNode.children = this.parentNode.children.filter((c) => c !== this);
  }
  addEventListener(type, fn) {
    (this.listeners[type] ||= []).push(fn);
  }
  // Fire the page's own handler without waiting for it: an async handler is suspended on its fetch,
  // so awaiting it here would deadlock a test that wants to look at the page mid-request.
  async dispatch(type, event = {}) {
    for (const fn of this.listeners[type] || []) {
      const pending = fn(event);
      if (pending && typeof pending.then === "function") pending.catch(() => {});
    }
    await flush(5);
  }
}

// The page's handlers are async, so a test needs one real macrotask to let the awaited fetch chain
// run to the end of its try/catch.
export const flush = (ms = 15) => new Promise((resolve) => setTimeout(resolve, ms));

export function createDocument(html) {
  const byId = new Map();
  for (const [, id] of html.matchAll(/id="([^"]+)"/g)) {
    const el = new Element("div");
    el.id = id;
    byId.set(id, el);
  }
  return {
    byId,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => new Element(tag),
    createTextNode: (text) => new TextNode(text),
  };
}

// Runs the single inline <script> of the shipped page against the shim, returning the document so
// tests can read the rendered log.
export function loadPage(html, fetchImpl) {
  const doc = createDocument(html);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  if (scripts.length !== 1) throw new Error(`expected one inline script, found ${scripts.length}`);
  new Function("document", "fetch", scripts[0][1])(doc, fetchImpl);
  return doc;
}

// Mimics fetch() closely enough that the page cannot tell it is not a browser: status, ok,
// statusText and a json() that throws on a non-JSON body exactly like Response.json() does. A reply
// is an Error (network failure), a string (raw body), or an object - either a { status, body }
// envelope or, with no status key, the 200 JSON payload itself.
function normalize(reply) {
  if (reply instanceof Error) return { error: reply };
  if (typeof reply === "string") return { status: 200, statusText: "OK", body: reply };
  if (reply && reply.status) {
    return { status: reply.status, statusText: reply.statusText || "", body: reply.body };
  }
  return { status: 200, statusText: "OK", body: reply };
}

export function fetching(...replies) {
  const calls = [];
  const impl = async (url, init) => {
    calls.push({ url, init });
    const reply = replies.length > 1 ? replies.shift() : replies[0];
    // A Promise as the reply lets a test hold the response open and look at the page mid-request.
    const { error, status, statusText, body } = normalize(reply instanceof Promise ? await reply : reply);
    if (error) throw error;
    const text = typeof body === "string" ? body : JSON.stringify(body);
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText,
      async json() {
        return JSON.parse(text);
      },
      async text() {
        return text;
      },
    };
  };
  impl.calls = calls;
  return impl;
}

export const boxes = (doc, id = "log") =>
  doc.byId.get(id).children.map((el) => ({ cls: el.className, text: el.textContent }));

// Real sockets need more than a macrotask, so tests wait for the box count they expect instead of
// guessing a delay.
export async function until(predicate, label, ms = 8000) {
  const started = Date.now();
  while (!predicate()) {
    if (Date.now() - started > ms) throw new Error(`timeout waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
