/** Books: contents lists, sections, safe rendering, PDFs, progress, and the prompts' parsers. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  asciidocToMarkdown,
  chapterOf,
  joinPath,
  loadSection,
  bookName,
  looksLikePdf,
  nameFromUrl,
  parseSummary,
  pdfLinkProblem,
  percentDone,
  renderMarkdown,
  repoRoot,
  resolveIncludes,
  splitProGitChapter,
  takeAnchor,
  tocFor,
  weekView,
  dayKey,
  cleanTemplates,
  splitByHeadings,
} from "../src/books.js";
import { companionPrompt, excerptFor, parseCompanion, parseExplanation, parseSayBack } from "../src/bookPrompts.js";
import { CATALOG, CATEGORIES } from "../src/bookCatalog.js";

const fakeFetch = (files: Record<string, string>) => async (url: string) => {
  if (!(url in files)) throw new Error(`404 ${url}`);
  return files[url];
};

test("SUMMARY.md gives the chapters in order, nested, without drafts or repeats", () => {
  const toc = parseSummary(
    [
      "# Summary",
      "[Title](title-page.md)",
      "- [Getting **Started**](ch01.md)",
      "  - [Install `it`](ch01-01.md)",
      "  - [Draft]()",
      "- [Again](ch01.md)",
      "- [Outside](https://example.com/x.md)",
      "- [Up](../secret.md)",
    ].join("\n"),
  );
  assert.deepEqual(
    toc.map((e) => [e.title, e.path, e.depth]),
    [
      ["Title", "title-page.md", 0],
      ["Getting Started", "ch01.md", 0],
      ["Install it", "ch01-01.md", 1],
    ],
  );
});

test("paths never climb out of the book", () => {
  assert.equal(joinPath("src/", "../listings/a.rs"), "listings/a.rs");
  assert.equal(joinPath("", "../x.md"), null);
  assert.equal(joinPath("", "https://evil.example/x"), null);
  assert.equal(repoRoot("https://raw.githubusercontent.com/o/r/main/src/"), "https://raw.githubusercontent.com/o/r/main/");
});

test("an mdBook section pulls in its code listings, and only from its own repository", async () => {
  const base = "https://raw.githubusercontent.com/o/r/main/src/";
  const fetch = fakeFetch({
    [`${base}SUMMARY.md`]: "- [One](ch01.md)",
    [`${base}ch01.md`]: "## One\n\n```rust\n{{#rustdoc_include ../listings/a.rs:main}}\n```\n\n```\n{{#include https://evil.example/x}}\n```\n",
    "https://raw.githubusercontent.com/o/r/main/listings/a.rs": "use x;\n// ANCHOR: main\nfn main() {}\n// ANCHOR_END: main\n",
  });
  const source = { kind: "mdbook" as const, base, summary: "SUMMARY.md" };
  const toc = await tocFor(source, fetch);
  const s = await loadSection(source, toc[0], fetch);
  assert.equal(s.title, "One");
  assert.match(s.markdown, /fn main\(\) \{\}/);
  assert.doesNotMatch(s.markdown, /use x/);
  assert.match(s.markdown, /could not be loaded/);
  assert.equal(takeAnchor("a\nb\nc\nd", "2:3"), "b\nc");
});

test("Pro Git chapters split into their own text, their sections and a summary", async () => {
  const chapter = "[[ch03]]\n== Git Branching\n\nIntro text.\n\ninclude::book/03/sections/nutshell.asc[]\n\n=== Summary\n\nDone.\n";
  const parts = splitProGitChapter(chapter);
  assert.equal(parts.title, "Git Branching");
  assert.deepEqual(parts.includes, ["book/03/sections/nutshell.asc"]);
  assert.equal(parts.tailTitle, "Summary");
  const base = "https://raw.githubusercontent.com/progit/progit2/main/";
  const toc = await tocFor({ kind: "progit", base, chapters: ["ch03.asc"] }, fakeFetch({ [`${base}ch03.asc`]: chapter }));
  assert.deepEqual(toc.map((e) => e.path), ["ch03.asc#intro", "book/03/sections/nutshell.asc", "ch03.asc#tail"]);
});

test("AsciiDoc becomes Markdown a reader can follow", () => {
  const md = asciidocToMarkdown(
    [
      "=== Branches",
      "(((branches)))",
      "A *bold* word, a \"`quote`\" and <<ch01#what_is_git_section>>.",
      "",
      "[source,console]",
      "----",
      "$ git branch testing",
      "----",
      "",
      "[NOTE]",
      "====",
      "Not special.",
      "====",
      "",
      "* one",
      "** two",
      "",
      "See https://git-scm.com[the site^].",
    ].join("\n"),
  );
  assert.match(md, /^### Branches$/m);
  assert.doesNotMatch(md, /\(\(\(/);
  assert.match(md, /\*\*bold\*\*/);
  assert.match(md, /“quote”/);
  assert.match(md, /_what is git_/);
  assert.match(md, /```console\n\$ git branch testing\n```/);
  assert.match(md, /> \*\*Note:\*\* Not special\./);
  assert.match(md, /^- one$/m);
  assert.match(md, /^  - two$/m);
  assert.match(md, /\[the site\]\(https:\/\/git-scm\.com\)/);
});

test("rendering never lets markup from a book through", () => {
  const { html } = renderMarkdown(
    [
      '<script>alert(1)</script> <img src="x" onerror="alert(2)"> <a href="javascript:alert(3)">x</a>',
      "",
      "[bad](javascript:alert(4)) [data](data:text/html,hi) ![pic](http://insecure.example/a.png)",
      "",
      '`<b>code</b>` and "quotes" & ampersands',
      "",
      '```html\n<div onclick="x">\n```',
    ].join("\n"),
    "https://raw.githubusercontent.com/o/r/main/src/ch.md",
  );
  assert.doesNotMatch(html, /<script|onerror|onclick="|javascript:|data:text/i);
  assert.doesNotMatch(html, /<img[^>]*http:\/\//);
  assert.match(html, /<code>&lt;b&gt;code&lt;\/b&gt;<\/code>/);
  assert.match(html, /&amp; ampersands/);
  assert.match(html, /&lt;div onclick=&quot;x&quot;&gt;/);
  // Every attribute in the output is one the renderer writes itself.
  for (const m of html.matchAll(/<[a-z0-9]+((?:\s+[a-z-]+="[^"]*")*)\s*\/?>/gi)) {
    for (const a of m[1].matchAll(/([a-z-]+)=/gi)) assert.ok(["href", "src", "alt", "loading", "data-ext", "data-section", "data-lang"].includes(a[1]), a[1]);
  }
});

test("rendering covers what books use: lists, tables, quotes, links between sections", () => {
  const fixture = fs.readFileSync(path.join(__dirname, "../test/harness/fixture-book.md"), "utf8");
  const nutshell = fixture.split(/^===== .+$/m)[2];
  const base = "https://raw.githubusercontent.com/o/r/main/src/";
  const r = renderMarkdown(nutshell, `${base}02-nutshell.md`);
  assert.match(r.html, /<h2>Branches in a nutshell<\/h2>/);
  assert.match(r.html, /<em>parent<\/em>/);
  assert.match(r.html, /<pre data-lang="console"><code>\$ git branch testing<\/code><\/pre>/);
  assert.match(r.html, /<table>.*<th>Command<\/th>.*<td><code>git switch name<\/code><\/td>/s);
  assert.match(r.html, /<ol><li>A branch is a name for one commit\.<\/li><li>HEAD says which branch you are on\.\s*<ul><li>It moves when you switch\.<\/li>/s);
  assert.match(r.html, /<blockquote><p><strong>Note:<\/strong>/);
  assert.match(r.html, /Raw HTML like this caption is reduced to its text\./);
  assert.doesNotMatch(r.html, /__injected|<span/);
  assert.ok(r.words > 200 && r.words < 400, String(r.words));

  const intro = fixture.split(/^===== .+$/m)[1];
  const linked = renderMarkdown(intro, `${base}01-intro.md`, (url) => (url === `${base}02-nutshell.md` ? 1 : null));
  assert.match(linked.html, /<a href="#" data-section="1">next section<\/a>/);
  assert.match(linked.html, /<a href="https:\/\/git-scm\.com\/" data-ext="1">Git website<\/a>/);
});

test("a PDF link is checked before anything is downloaded", () => {
  assert.equal(pdfLinkProblem(""), "Paste a link to a PDF.");
  assert.match(pdfLinkProblem("book.pdf") ?? "", /not a link/);
  assert.match(pdfLinkProblem("file:///etc/passwd") ?? "", /not a link/);
  assert.equal(pdfLinkProblem(" https://example.com/a.pdf "), null);
  assert.equal(nameFromUrl("https://example.com/files/My%20Book.pdf?x=1"), "My Book.pdf");
  assert.equal(nameFromUrl("https://example.com/"), "example.com");
  assert.equal(bookName("_OceanofPDF.com_Clean_Agile__Back_to_Basics_-_Robert_C_Martin.pdf"), "Clean Agile Back to Basics - Robert C Martin");
  assert.equal(bookName("Systems Notes.PDF"), "Systems Notes");
  assert.equal(bookName("example.com"), "example.com");
  assert.equal(bookName(".pdf"), ".pdf");
  assert.equal(looksLikePdf(new TextEncoder().encode("%PDF-1.7\n...")), true);
  assert.equal(looksLikePdf(new TextEncoder().encode("<!doctype html><html>")), false);
});

test("progress: a week from Monday, percentages, and which chapter a section is in", () => {
  const wed = new Date(2026, 11, 23, 15);
  const days = { [dayKey(new Date(2026, 11, 21))]: 600, [dayKey(new Date(2026, 11, 22))]: 30, [dayKey(wed)]: 120, [dayKey(new Date(2026, 11, 14))]: 999 };
  const w = weekView(days, wed);
  assert.deepEqual(w.days.map((d) => d.read), [true, false, true, false, false, false, false], "half a minute does not count as a day");
  assert.equal(w.days[2].today, true);
  assert.equal(w.daysRead, 2);
  assert.equal(w.minutes, 13, "only this week's minutes");
  assert.equal(percentDone(1, 3), 33);
  assert.equal(percentDone(0, 0), 0);
  const toc = [{ depth: 0 }, { depth: 1 }, { depth: 0 }, { depth: 1 }].map((e, i) => ({ ...e, title: String(i), path: `${i}.md` }));
  assert.deepEqual(chapterOf(toc, 3), { chapter: 2, chapters: 2 });
});

test("the questions around a section are checked before they are shown", () => {
  const good = { predict: { question: "How much is copied?", choices: ["All", "Some", "None"], answer: 2, reveal: "Nothing is copied." }, point: "A branch is a name.", sayBack: "What do you tell a teammate?" };
  assert.deepEqual(parseCompanion("Here you go:\n" + JSON.stringify(good)), good);
  assert.equal(parseCompanion(JSON.stringify({ ...good, predict: { ...good.predict, answer: 3 } })), null);
  assert.equal(parseCompanion(JSON.stringify({ ...good, predict: { ...good.predict, choices: ["All", "all", "None"] } })), null);
  assert.equal(parseCompanion(JSON.stringify({ ...good, point: "" })), null);
  assert.equal(parseCompanion("not json"), null);
  assert.deepEqual(parseSayBack('{"right": "The name part.", "missed": ""}'), { right: "The name part.", missed: "" });
  assert.equal(parseSayBack('{"right": "", "missed": ""}'), null);
  assert.equal(parseExplanation("  plain words  "), "plain words");
  assert.equal(parseExplanation(""), null);
  const long = "para one.\n\n".repeat(2000);
  assert.match(excerptFor(long, 500), /continues; this is its first part/);
  assert.match(companionPrompt({ book: "B", section: "S", text: "t", depth: "Junior" }).user, /House style/);
});

test("the catalogue is well formed", () => {
  const ids = new Set<string>();
  for (const b of CATALOG) {
    assert.ok(!ids.has(b.id), `duplicate id ${b.id}`);
    ids.add(b.id);
    assert.ok(CATEGORIES.includes(b.category), `${b.id}: unknown category ${b.category}`);
    assert.match(b.url, /^https:\/\//, b.id);
    assert.ok(b.title && b.author && b.licence, b.id);
    assert.ok(Boolean(b.source) !== Boolean(b.pdf), `${b.id}: needs exactly one download, text or PDF`);
    if (b.pdf) assert.match(b.pdf, /^https:\/\/\S+$/, b.id);
    if (b.source) assert.match(b.source.base, /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[^/]+\/.*\/?$/, b.id);
  }
  for (const c of CATEGORIES) assert.ok(CATALOG.some((b) => b.category === c), `empty category ${c}`);
});

test("template markers become pictures and quotes, or go", () => {
  const md = cleanTemplates(
    ['{{meta {docid: values}}}', '{{quote {author: "Master Yuan-Ma", chapter: true}', "", "Below the surface.", "", "quote}}", '{{index "binary data", [a, b]}}', "Bits are {{index bit}}two-valued.", '{{figure {url: "img/a.jpg", alt: "Dots"}}}'].join("\n"),
  );
  assert.doesNotMatch(md, /\{\{|\}\}/);
  assert.match(md, /> Below the surface\./);
  assert.match(md, /> — Master Yuan-Ma/);
  assert.match(md, /Bits are two-valued\./);
  assert.match(md, /!\[Dots\]\(img\/a\.jpg\)/);
  assert.doesNotMatch(renderMarkdown("---\ntitle: x\n---\n# Hi", "https://example.com/").html, /title: x/);
});

test("a book in one file is read part by part, never cutting code", async () => {
  const filler = (n: number) => Array.from({ length: n }, () => "word").join(" ");
  const md = ["# Book", "", filler(200), "", "## One", filler(200), "```", "## not a heading", "```", "", "## Tiny", "x", "", "## Two", filler(200)].join("\n");
  const parts = splitByHeadings(md);
  assert.deepEqual(parts.map((p) => p.title), ["Book", "One", "Two"]);
  assert.match(parts[1].markdown, /## not a heading/);
  assert.match(parts[1].markdown, /## Tiny/, "a part under 150 words joins the one before it");
  const base = "https://raw.githubusercontent.com/o/r/main/";
  const fetch = fakeFetch({ [`${base}README.md`]: md });
  const source = { kind: "files" as const, base, files: [{ title: "Book", path: "README.md" }] };
  const toc = await tocFor(source, fetch);
  assert.deepEqual(toc.map((e) => e.path), ["README.md#part-0", "README.md#part-1", "README.md#part-2"]);
  assert.match((await loadSection(source, toc[2], fetch)).markdown, /^## Two/);
});
