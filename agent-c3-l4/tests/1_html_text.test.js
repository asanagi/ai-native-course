// tests/1_html_text.test.js  (Layer 1 — lesson 3.4 delta: htmlToText in src/web_fetch.js)
// Pure string contract: the lesson claims web noise is stripped and the result is
// capped at 8,000 characters, so every claim is pinned against the shipped regex
// chain, including the cases where the shipped chain is narrower than the prose.
import test from "node:test";
import assert from "node:assert/strict";
import { htmlToText } from "../src/web_fetch.js";

test("block-level closing tags become line breaks", () => {
  assert.equal(htmlToText("<h1>T</h1><ul><li>x</li><li>y</li></ul>"), "T\n x\n y");
});

test("the opening form of a block tag still collapses to a space", () => {
  // Only the closing form is listed in the pattern, so the next block starts
  // with the space left behind by its opening tag.
  assert.equal(htmlToText("<p>a</p><p>b</p>"), "a\n b");
});

test("script, style, noscript and svg bodies disappear entirely", () => {
  assert.equal(htmlToText("<p>keep</p><script>var a=1;\nvar b=2;</script><p>after</p>"), "keep\n after");
  assert.equal(htmlToText("<style>a{color:red}</style>body"), "body");
  assert.equal(htmlToText("<noscript>js off</noscript><svg><path d='x'/></svg>real"), "real");
});

test("the noise-tag match ignores tag and case spelling", () => {
  assert.equal(htmlToText("<STYLE>a{color:red}</STYLE>body"), "body");
  assert.equal(htmlToText("<SCRIPT>alert(1)</ScRiPt>done"), "done");
});

test("PIN: a noise element only ends at its own closing tag, so mismatched markup leaks its body", () => {
  // The pattern back-references the opening tag name, so <script> ... </style>
  // never matches and the payload falls through to the generic tag stripper.
  assert.equal(htmlToText("<script>alert(1)</style>oops"), "alert(1) oops");
});

test("inline tags become a single space instead of a break", () => {
  assert.equal(htmlToText("keep<strong>bold</strong>text"), "keep bold text");
});

test("the five named entities decode and unknown ones stay literal", () => {
  assert.equal(
    htmlToText("A &amp; B &lt;C&gt; &quot;q&quot; &#39;s&#39; &nbsp;x &copy;y"),
    'A & B <C> "q" \'s\' x &copy;y'
  );
});

test("PIN: decoding is chained, so a double-escaped entity decodes twice", () => {
  assert.equal(htmlToText("&amp;lt;"), "<");
});

test("whitespace runs collapse to one space and the result is trimmed", () => {
  assert.equal(htmlToText("   lots   of    spaces   "), "lots of spaces");
});

test("three or more newlines collapse into a single blank line", () => {
  assert.equal(htmlToText("<div>a</div>\n\n\n\n<div>b</div>"), "a\n\n b");
});

test("PIN: <br> produces a space, not a break, because only </br> is listed", () => {
  assert.equal(htmlToText("one<br>two<br/>three"), "one two three");
});

test("attributes vanish together with their tag", () => {
  assert.equal(htmlToText('<a href="x" class="y  z">link</a>'), "link");
});

test("HTML comments are removed by the generic tag pattern", () => {
  assert.equal(htmlToText("<!-- hidden --><p>visible</p>"), "visible");
});

test("table cells flatten to space-separated text", () => {
  assert.equal(htmlToText("<table><tr><td>1</td><td>2</td></tr></table>"), "1 2");
});

test("adjacent block closers leave exactly one blank line", () => {
  assert.equal(htmlToText("<article><section>s</section></article>end"), "s\n\nend");
});

test("a page of exactly 8000 characters is returned whole and unflagged", () => {
  const out = htmlToText("x".repeat(8000));
  assert.equal(out.length, 8000);
  assert.ok(!out.includes("truncated"));
});

test("a page past 8000 characters is cut at the cap and flagged", () => {
  const out = htmlToText("x".repeat(8001));
  assert.ok(out.endsWith("\n...(truncated)"));
  assert.equal(out.length, 8000 + "\n...(truncated)".length);
  assert.equal(out.slice(0, 8000), "x".repeat(8000));
});

test("the cap applies after cleaning, so markup itself costs nothing", () => {
  const noisy = `${"<div>".repeat(4000)}${"y".repeat(8000)}`;
  const out = htmlToText(noisy);
  assert.equal(out.slice(0, 8000), "y".repeat(8000));
});
