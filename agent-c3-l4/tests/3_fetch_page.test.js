// tests/3_fetch_page.test.js  (Layer 2 — lesson 3.4 delta: fetchWebPage contract)
// The transport is faked (see helpers/fake_fetch.js) because the host guard makes
// a local origin unreachable by design; everything between the guard and the
// socket — option wiring, ok check, content negotiation, cap asymmetry, redirect
// reporting — is the shipped code under test.
import test from "node:test";
import assert from "node:assert/strict";
import { fetchWebPage } from "../src/web_fetch.js";
import { installFakeFetch, spyTimeoutSignals } from "./helpers/fake_fetch.js";

const HTML = "<h1>Guide</h1><script>secret()</script><p>refund within 30 days</p>";

function okPage(extra = {}) {
  return { body: HTML, contentType: "text/html; charset=utf-8", ...extra };
}

test("the result carries exactly the four documented fields, in order", async () => {
  const fake = installFakeFetch(() => okPage());
  try {
    const page = await fetchWebPage("https://example.com/guide");
    assert.deepEqual(Object.keys(page), ["url", "status", "contentType", "text"]);
    assert.equal(page.status, 200);
    assert.equal(page.contentType, "text/html; charset=utf-8");
  } finally {
    fake.restore();
  }
});

test("fetch is handed the parsed URL object, not the caller's string", async () => {
  const fake = installFakeFetch(() => okPage());
  try {
    await fetchWebPage("https://example.com");
    assert.equal(fake.calls.length, 1);
    assert.ok(fake.calls[0].input instanceof URL);
    assert.equal(fake.calls[0].url, "https://example.com/");
  } finally {
    fake.restore();
  }
});

test("the normalised href is what callers get back for citations", async () => {
  const fake = installFakeFetch(() => okPage());
  try {
    const page = await fetchWebPage("https://example.com");
    assert.equal(page.url, "https://example.com/");
    assert.equal(page.url, new URL("https://example.com").href);
  } finally {
    fake.restore();
  }
});

test("the shipped user agent is advertised on every request", async () => {
  const fake = installFakeFetch(() => okPage());
  try {
    await fetchWebPage("https://example.com/guide");
    assert.equal(fake.calls[0].init.headers["User-Agent"], "local-agent/1.0");
  } finally {
    fake.restore();
  }
});

test("the default guard budget is a ten second abort signal", async () => {
  const spy = spyTimeoutSignals();
  const fake = installFakeFetch(() => okPage());
  try {
    const page = await fetchWebPage("https://example.com/guide");
    assert.deepEqual(spy.seen, [10000]);
    assert.ok(fake.calls[0].signal instanceof AbortSignal);
    assert.equal(page.status, 200);
  } finally {
    fake.restore();
    spy.restore();
  }
});

test("timeoutMs is forwarded to AbortSignal.timeout", async () => {
  const spy = spyTimeoutSignals();
  const fake = installFakeFetch(() => okPage());
  try {
    await fetchWebPage("https://example.com/guide", { timeoutMs: 333 });
    assert.deepEqual(spy.seen, [333]);
  } finally {
    fake.restore();
    spy.restore();
  }
});

test("the abort signal really cancels a slow origin", async () => {
  const fake = installFakeFetch(() => okPage({ delayMs: 600 }));
  try {
    await assert.rejects(
      () => fetchWebPage("https://example.com/slow", { timeoutMs: 40 }),
      (err) => {
        assert.equal(err.name, "TimeoutError");
        return true;
      }
    );
    assert.equal(fake.calls[0].bodyRead, false, "an aborted wait must not read the body");
  } finally {
    fake.restore();
  }
});

test("a response that arrives inside the budget is unaffected", async () => {
  const fake = installFakeFetch(() => okPage({ delayMs: 30 }));
  try {
    const page = await fetchWebPage("https://example.com/fast", { timeoutMs: 5000 });
    assert.ok(page.text.includes("Guide"));
  } finally {
    fake.restore();
  }
});

test("a non-ok status throws with the status and the target href", async () => {
  const fake = installFakeFetch(() => okPage({ status: 404, body: "<p>gone</p>" }));
  try {
    await assert.rejects(
      () => fetchWebPage("https://example.com/missing?page=2"),
      (err) => {
        assert.equal(err.message, "HTTP 404 fetching https://example.com/missing?page=2");
        return true;
      }
    );
    assert.equal(fake.calls[0].bodyRead, false, "error bodies are never pulled into context");
  } finally {
    fake.restore();
  }
});

test("PIN: a 301 is an error, because redirects are not followed by hand here", async () => {
  const fake = installFakeFetch(() => okPage({ status: 301, finalUrl: "https://example.com/new" }));
  try {
    await assert.rejects(() => fetchWebPage("https://example.com/old"), /HTTP 301 fetching/);
  } finally {
    fake.restore();
  }
});

test("an html body is cleaned before it reaches the model", async () => {
  const fake = installFakeFetch(() => okPage());
  try {
    const page = await fetchWebPage("https://example.com/guide");
    assert.equal(page.text, "Guide\n refund within 30 days");
    assert.ok(!page.text.includes("secret"));
  } finally {
    fake.restore();
  }
});

test("a text/plain body is passed through with its markup intact", async () => {
  const fake = installFakeFetch(() => okPage({ contentType: "text/plain; charset=utf-8" }));
  try {
    const page = await fetchWebPage("https://example.com/raw");
    assert.equal(page.text, HTML);
  } finally {
    fake.restore();
  }
});

test("PIN: a missing content-type header takes the raw branch, not the cleaner", async () => {
  const fake = installFakeFetch(() => ({ body: HTML, contentType: null }));
  try {
    const page = await fetchWebPage("https://example.com/unknown");
    assert.equal(page.contentType, "");
    assert.equal(page.text, HTML);
  } finally {
    fake.restore();
  }
});

test("PIN: the 8000 cap is asymmetric - html gets a marker, raw bodies are cut silently", async () => {
  const htmlFake = installFakeFetch(() => okPage({ body: `<p>${"x".repeat(9000)}</p>` }));
  try {
    const cleaned = await fetchWebPage("https://example.com/doc.html");
    assert.ok(cleaned.text.endsWith("\n...(truncated)"));
  } finally {
    htmlFake.restore();
  }
  const rawFake = installFakeFetch(() =>
    okPage({ contentType: "text/plain", body: "y".repeat(9000) })
  );
  try {
    const raw = await fetchWebPage("https://example.com/doc.txt");
    assert.equal(raw.text, "y".repeat(8000));
    assert.ok(!raw.text.includes("truncated"));
  } finally {
    rawFake.restore();
  }
});

test("a redirected response is reported under its final url", async () => {
  const fake = installFakeFetch(() =>
    okPage({ finalUrl: "https://cdn.example.com/guide/final" })
  );
  try {
    const page = await fetchWebPage("https://example.com/guide");
    assert.equal(page.url, "https://cdn.example.com/guide/final");
  } finally {
    fake.restore();
  }
});

test("PIN: an empty response url falls back to the request href", async () => {
  const fake = installFakeFetch(() => okPage({ finalUrl: "" }));
  try {
    const page = await fetchWebPage("https://example.com/guide?a=1");
    assert.equal(page.url, "https://example.com/guide?a=1");
  } finally {
    fake.restore();
  }
});

test("a transport failure is rethrown verbatim for the tool wrapper", async () => {
  const fake = installFakeFetch(() => {
    throw new TypeError("fetch failed");
  });
  try {
    await assert.rejects(() => fetchWebPage("https://example.com/down"), (err) => {
      assert.equal(err.message, "fetch failed");
      return true;
    });
    assert.equal(fake.calls.length, 1);
  } finally {
    fake.restore();
  }
});
