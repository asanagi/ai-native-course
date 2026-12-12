// tests/2_host_guard.test.js  (Layer 1+2 — lesson 3.4 delta: SSRF guard)
// isBlockedHost() is the lesson's headline safety claim, so both the pure matrix
// and the real code path are checked: an unreachable-by-design host must fail
// before any socket is opened, which a live loopback server proves from the
// other side (it records zero requests).
import test from "node:test";
import assert from "node:assert/strict";
import { isBlockedHost, fetchWebPage } from "../src/web_fetch.js";
import { installFakeFetch, startLocalOrigin } from "./helpers/fake_fetch.js";

test("the named loopback spellings are blocked", () => {
  for (const h of ["localhost", "0.0.0.0", "::1", "[::1]"]) {
    assert.equal(isBlockedHost(h), true, `${h} should be blocked`);
  }
});

test("matching is case-insensitive on the hostname", () => {
  assert.equal(isBlockedHost("LOCALHOST"), true);
  assert.equal(isBlockedHost("LocalHost"), true);
});

test("the whole 127 range is blocked, not just 127.0.0.1", () => {
  for (const h of ["127.0.0.1", "127.9.9.9", "127.255.255.254"]) {
    assert.equal(isBlockedHost(h), true, `${h} should be blocked`);
  }
});

test("private ranges and the cloud metadata address are blocked", () => {
  for (const h of ["10.0.0.1", "10.255.1.1", "192.168.1.1", "169.254.169.254"]) {
    assert.equal(isBlockedHost(h), true, `${h} should be blocked`);
  }
});

test("172 blocks only the private slice, 16 through 31 inclusive", () => {
  assert.equal(isBlockedHost("172.16.0.1"), true);
  assert.equal(isBlockedHost("172.31.255.255"), true);
  assert.equal(isBlockedHost("172.15.255.255"), false);
  assert.equal(isBlockedHost("172.32.0.1"), false);
});

test("ordinary public hosts are allowed", () => {
  for (const h of ["example.com", "8.8.8.8", "docs.canonical.com", "100.64.0.1"]) {
    assert.equal(isBlockedHost(h), false, `${h} should be allowed`);
  }
});

test("PIN: the guard matches address prefixes textually, not numerically", () => {
  // "10." anchored at the start of the hostname, so a lookalike domain is
  // rejected while CGNAT 100.64/10 (also non-public) sails through.
  assert.equal(isBlockedHost("10.example.com"), true);
  assert.equal(isBlockedHost("192.168.internal"), true);
  assert.equal(isBlockedHost("100.64.0.1"), false);
  assert.equal(isBlockedHost("evil10.com"), false);
});

test("PIN: a subdomain of a loopback-looking host is not caught", () => {
  assert.equal(isBlockedHost("app.localhost"), false);
  assert.equal(isBlockedHost("in10.net"), false);
});

test("fetchWebPage refuses a blocked host before touching the transport", async () => {
  const fake = installFakeFetch(() => {
    throw new Error("the guard must not reach fetch");
  });
  try {
    await assert.rejects(
      () => fetchWebPage("http://127.0.0.1:3000/latest/meta-data"),
      (err) => {
        assert.equal(err.message, "Blocked local or private host: 127.0.0.1");
        return true;
      }
    );
    assert.equal(fake.calls.length, 0, "fetch must never be called");
  } finally {
    fake.restore();
  }
});

test("only http and https survive the protocol gate", async () => {
  const fake = installFakeFetch(() => {
    throw new Error("the protocol gate must short-circuit");
  });
  try {
    for (const [url, proto] of [
      ["file:///c:/windows/win.ini", "file:"],
      ["data:text/html,<script>alert(1)</script>", "data:"],
      ["ftp://internal/pub/secret.txt", "ftp:"],
    ]) {
      await assert.rejects(
        () => fetchWebPage(url),
        (err) => {
          assert.equal(err.message, `Unsupported URL protocol: ${proto}`);
          return true;
        }
      );
    }
    assert.equal(fake.calls.length, 0);
  } finally {
    fake.restore();
  }
});

test("PIN: an unparseable url fails in new URL() with the platform message, not a guard message", async () => {
  const fake = installFakeFetch(() => ({}));
  try {
    for (const bad of [undefined, "", "not a url"]) {
      await assert.rejects(
        () => fetchWebPage(bad),
        (err) => {
          assert.ok(err instanceof TypeError, `${String(bad)}: expected TypeError`);
          assert.equal(err.message, "Invalid URL");
          return true;
        }
      );
    }
    assert.equal(fake.calls.length, 0);
  } finally {
    fake.restore();
  }
});

test("a live loopback server never sees a request for itself", async () => {
  const origin = await startLocalOrigin();
  try {
    await assert.rejects(
      () => fetchWebPage(origin.urls.ip),
      /Blocked local or private host: 127\.0\.0\.1/
    );
    await assert.rejects(
      () => fetchWebPage(origin.urls.named),
      /Blocked local or private host: localhost/
    );
    assert.deepEqual(origin.hits, [], "the guard must stop the socket, not the response");
  } finally {
    await origin.close();
  }
});
