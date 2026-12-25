/**
 * Books: where a book's text comes from, and how it becomes a page.
 *
 * A book in the catalogue is a title and, when its licence allows the text to
 * be shown here, a pointer to its source files in the author's own repository.
 * Nothing is bundled: the contents list and the sections are fetched when the
 * learner adds the book.
 *
 * Everything fetched is untrusted. `renderMarkdown` builds HTML from escaped
 * text only: raw HTML in a source file is dropped to its text, links and
 * images are kept only when they are http(s), and no attribute is ever built
 * from unescaped input.
 *
 * No `vscode` and no I/O of its own: fetching is passed in.
 */

export type BookSource =
  /** mdBook, GitBook, HonKit: a SUMMARY.md of links to chapter files. */
  | { kind: "mdbook"; base: string; summary: string }
  /** A known, ordered list of Markdown files. */
  | { kind: "files"; base: string; files: ReadonlyArray<{ title: string; path: string }> }
  /** Pro Git's layout: AsciiDoc chapter files that include their sections. */
  | { kind: "progit"; base: string; chapters: readonly string[] };

export interface CatalogBook {
  id: string;
  title: string;
  author: string;
  category: string;
  /** Where the whole book is free to read. */
  url: string;
  licence: string;
  /** Markdown the reader shows section by section. */
  source?: BookSource;
  /** Or the whole book as one PDF, from the author's or publisher's own site. */
  pdf?: string;
}

export interface TocEntry {
  title: string;
  /** Relative to the source's base. Pro Git chapter text uses `file#intro` and `file#tail`. */
  path: string;
  /** 0 for a chapter, 1 and up for what sits under it. */
  depth: number;
}

/** Returns the text at a URL, or throws. */
export type Fetch = (url: string) => Promise<string>;

/* ------------------------------------------------------------------ *
 * URLs
 * ------------------------------------------------------------------ */

/** `rel` against `base`, or null when the result is not http(s). */
export function resolveUrl(base: string, rel: string): string | null {
  try {
    const url = new URL(rel, base);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/** The directory part of a path: `a/b/c.md` gives `a/b/`. */
const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/") + 1) : "");

/** Joins and normalises a relative path, refusing to climb above the base. */
export function joinPath(dir: string, rel: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(rel) || rel.startsWith("//")) return null;
  const out: string[] = [];
  for (const part of (rel.startsWith("/") ? rel : dir + rel).split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (!out.length) return null;
      out.pop();
    } else out.push(part);
  }
  return out.join("/");
}

/* ------------------------------------------------------------------ *
 * The contents list
 * ------------------------------------------------------------------ */

/** The chapters an mdBook-style SUMMARY.md links to, in order. Drafts (no link) are skipped. */
export function parseSummary(text: string): TocEntry[] {
  const entries: TocEntry[] = [];
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const m = /^(\s*)(?:[-*+]\s+|\d+\.\s+)?\[([^\]]+)\]\(\s*<?([^)\s>]+)>?\s*(?:"[^"]*")?\)/.exec(line);
    if (!m) continue;
    const indent = m[1].replace(/\t/g, "    ").length;
    const path = joinPath("", m[3].split("#")[0].replace(/^\.\//, ""));
    if (!path || !/\.(md|markdown)$/i.test(path) || seen.has(path)) continue;
    seen.add(path);
    const listed = /^\s*(?:[-*+]|\d+\.)\s/.test(line);
    entries.push({ title: plain(m[2]), path, depth: listed ? Math.min(3, Math.floor(indent / 2)) : 0 });
  }
  // A list whose items are all indented one step starts at depth 0.
  const least = entries.length ? Math.min(...entries.map((e) => e.depth)) : 0;
  return entries.map((e) => ({ ...e, depth: e.depth - least }));
}

/** Markdown marks removed from a title: `**a** _b_ \`c\`` gives `a b c`. */
function plain(text: string): string {
  return text
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*|__/g, "")
    .replace(/(^|\W)[*_](\S[^*_]*)[*_](?=\W|$)/g, "$1$2")
    .replace(/\\([\\`*_{}[\]()#+.!-])/g, "$1")
    .trim();
}

/** `basic-branching-and-merging.asc` gives `Basic branching and merging`, until the real title is read. */
function titleFromFile(path: string): string {
  const name = path.split("/").pop()!.replace(/\.[a-z]+$/i, "").replace(/^\d+[-_]/, "").replace(/[-_]+/g, " ").trim();
  return name ? name[0].toUpperCase() + name.slice(1) : path;
}

/** The contents of a book. For Pro Git this reads every chapter file; for the others, one file or none. */
export async function tocFor(source: BookSource, fetch: Fetch): Promise<TocEntry[]> {
  if (source.kind === "files") {
    if (source.files.length !== 1) return source.files.map((f) => ({ title: f.title, path: f.path, depth: 0 }));
    // A whole book in one file is read part by part, split at its own headings.
    const file = source.files[0];
    const url = resolveUrl(source.base, file.path);
    if (!url) throw new Error("The book's address is not valid.");
    const parts = splitByHeadings(await fetch(url));
    if (parts.length < 2) return [{ title: file.title, path: file.path, depth: 0 }];
    return parts.map((p, i) => ({ title: i === 0 ? p.title || file.title : p.title, path: `${file.path}#part-${i}`, depth: i === 0 ? 0 : 1 }));
  }
  if (source.kind === "mdbook") {
    const url = resolveUrl(source.base, source.summary);
    if (!url) throw new Error("The book's address is not valid.");
    const toc = parseSummary(await fetch(url));
    // SUMMARY.md may sit beside the chapters or above them; paths in it are relative to it.
    const dir = dirOf(source.summary);
    return toc.map((e) => ({ ...e, path: dir + e.path }));
  }
  const out: TocEntry[] = [];
  const files = await Promise.all(source.chapters.map((c) => fetch(resolveUrl(source.base, c) ?? "")));
  files.forEach((text, i) => {
    const file = source.chapters[i];
    const parts = splitProGitChapter(text);
    out.push({ title: parts.title || titleFromFile(file), path: `${file}#intro`, depth: 0 });
    for (const inc of parts.includes) out.push({ title: titleFromFile(inc), path: inc, depth: 1 });
    if (parts.tail.trim()) out.push({ title: parts.tailTitle || "Summary", path: `${file}#tail`, depth: 1 });
  });
  return out;
}

interface ProGitChapter {
  title: string;
  intro: string;
  includes: string[];
  tail: string;
  tailTitle: string;
}

/** A Pro Git chapter file: its own opening text, the section files it includes, and what follows them. */
export function splitProGitChapter(text: string): ProGitChapter {
  const lines = text.split(/\r?\n/);
  const includes: string[] = [];
  const intro: string[] = [];
  const tail: string[] = [];
  let title = "";
  for (const line of lines) {
    const inc = /^include::([^\[\s]+)\[/.exec(line);
    if (inc) {
      const path = joinPath("", inc[1]);
      if (path && /\.(asc|adoc)$/i.test(path)) includes.push(path);
      continue;
    }
    if (!title) {
      const h = /^==?\s+(.+)$/.exec(line);
      if (h) title = h[1].trim();
    }
    (includes.length ? tail : intro).push(line);
  }
  const tailTitle = (/^=+\s+(.+)$/m.exec(tail.join("\n")) ?? [])[1] ?? "";
  return { title, intro: intro.join("\n"), includes, tail: tail.join("\n"), tailTitle: tailTitle.trim() };
}

/* ------------------------------------------------------------------ *
 * One section, as Markdown
 * ------------------------------------------------------------------ */

/** Below this many words a part is joined to the one before it. */
const MIN_PART_WORDS = 150;

/**
 * One long Markdown file cut at its second-level headings (or third-level,
 * when it has no second-level ones). Code fences are never cut. Very short
 * parts are joined to the one before, so the contents list stays readable.
 */
export function splitByHeadings(markdown: string): Array<{ title: string; markdown: string }> {
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const fenceless = (test: (line: string) => boolean) => {
    let fence = false;
    return lines.map((l) => {
      if (/^\s*(```|~~~)/.test(l)) fence = !fence;
      return !fence && test(l);
    });
  };
  let marks = fenceless((l) => /^##\s+\S/.test(l));
  if (marks.filter(Boolean).length < 2) marks = fenceless((l) => /^###\s+\S/.test(l));
  const parts: Array<{ title: string; markdown: string }> = [];
  let current: string[] = [];
  let title = firstHeading(markdown);
  marks.forEach((isHead, i) => {
    if (isHead && current.join("").trim()) {
      parts.push({ title, markdown: current.join("\n") });
      current = [];
      title = "";
    }
    if (isHead) title = plain(lines[i].replace(/^#+\s+/, "").replace(/\s*#+\s*$/, "").replace(/<[^>]+>/g, ""));
    current.push(lines[i]);
  });
  if (current.join("").trim()) parts.push({ title, markdown: current.join("\n") });
  const words = (t: string) => t.split(/\s+/).filter(Boolean).length;
  const joined: typeof parts = [];
  for (const p of parts) {
    const last = joined[joined.length - 1];
    if (last && (words(p.markdown) < MIN_PART_WORDS || !p.title)) last.markdown += `\n${p.markdown}`;
    else joined.push({ ...p });
  }
  // A title and a line of introduction are not a part of their own: they open the first real one.
  if (joined.length > 1 && words(joined[0].markdown) < MIN_PART_WORDS) {
    const [first, second] = joined.splice(0, 2);
    joined.unshift({ title: second.title, markdown: `${first.markdown}\n${second.markdown}` });
  }
  return joined;
}

export interface LoadedSection {
  markdown: string;
  /** The section's own first heading, when it has one. */
  title: string;
  /** The URL relative links and images in it resolve against. */
  base: string;
}

const MAX_INCLUDES = 60;

/** Fetches one section and returns it as Markdown, with code listings pulled in. */
export async function loadSection(source: BookSource, entry: TocEntry, fetch: Fetch): Promise<LoadedSection> {
  const [file, part] = entry.path.split("#");
  const url = resolveUrl(source.base, file);
  if (!url) throw new Error("This section's address is not valid.");
  const raw = await fetch(url);
  if (source.kind === "progit") {
    const text = part ? (part === "tail" ? splitProGitChapter(raw).tail : splitProGitChapter(raw).intro) : raw;
    const markdown = asciidocToMarkdown(text);
    // Pro Git's images are addressed from the top of the repository.
    return { markdown, title: firstHeading(markdown), base: source.base };
  }
  const piece = /^part-(\d+)$/.exec(part ?? "");
  const text = piece ? (splitByHeadings(raw)[Number(piece[1])]?.markdown ?? "") : raw;
  const markdown = await resolveIncludes(text, dirOf(file), source.base, fetch);
  return { markdown, title: firstHeading(markdown), base: url };
}

function firstHeading(markdown: string): string {
  const m = /^#{1,6}\s+(.+?)\s*#*\s*$/m.exec(markdown.replace(/^(```|~~~)[\s\S]*?^\1\s*$/gm, ""));
  return m ? plain(m[1].replace(/\s*\{#[^}]*\}\s*$/, "").replace(/<[^>]+>/g, "")) : "";
}

/**
 * mdBook's `{{#include file}}` and `{{#rustdoc_include file:anchor}}`: the
 * code a chapter shows lives in other files. Each is fetched and put in place.
 */
export async function resolveIncludes(markdown: string, dir: string, base: string, fetch: Fetch): Promise<string> {
  const pattern = /\{\{\s*#(?:rustdoc_include|include|playground)\s+([^}\s]+)\s*\}\}/g;
  const wanted = [...markdown.matchAll(pattern)].slice(0, MAX_INCLUDES);
  if (!wanted.length) return markdown.replace(/\{\{\s*#[a-z_]+[^}]*\}\}/g, "");
  const texts = new Map<string, string>();
  await Promise.all(
    [...new Set(wanted.map((m) => m[1]))].map(async (spec) => {
      const [rel, ...anchor] = spec.split(":");
      // A listing may sit beside the chapters' folder (../listings/...), but never outside the book's repository.
      const candidate = /^[a-z][a-z0-9+.-]*:|^\/\//i.test(rel) ? null : resolveUrl(resolveUrl(base, dir) ?? base, rel);
      const url = candidate && candidate.startsWith(repoRoot(base)) ? candidate : null;
      try {
        if (!url) throw new Error("bad path");
        texts.set(spec, takeAnchor(await fetch(url), anchor.join(":")));
      } catch {
        texts.set(spec, `(this listing could not be loaded: ${rel})`);
      }
    }),
  );
  return markdown
    .replace(pattern, (whole, spec: string) => (texts.has(spec) ? texts.get(spec)!.replace(/\s+$/, "") : ""))
    .replace(/\{\{\s*#[a-z_]+[^}]*\}\}/g, "");
}

/** The top of the repository a raw file lives in, or the site when it is not a raw GitHub address. */
export function repoRoot(base: string): string {
  try {
    const url = new URL(base);
    const parts = url.pathname.split("/").filter(Boolean);
    return url.hostname === "raw.githubusercontent.com" && parts.length >= 3 ? `${url.origin}/${parts.slice(0, 3).join("/")}/` : `${url.origin}/`;
  } catch {
    return base;
  }
}

/** The part of an included file an anchor names: `ANCHOR: name` markers, or `from:to` line numbers. */
export function takeAnchor(text: string, anchor: string): string {
  const lines = text.split(/\r?\n/);
  const isMark = (l: string) => /ANCHOR(_END)?:\s*[\w-]+/.test(l);
  if (!anchor) return lines.filter((l) => !isMark(l)).join("\n");
  const range = /^(\d*)(?::(\d*))?$/.exec(anchor);
  if (range) {
    const from = range[1] ? Number(range[1]) : 1;
    const to = range[2] === undefined ? from : range[2] ? Number(range[2]) : lines.length;
    return lines.slice(Math.max(0, from - 1), to).join("\n");
  }
  const name = anchor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const start = lines.findIndex((l) => new RegExp(`ANCHOR:\\s*${name}\\b`).test(l));
  const end = lines.findIndex((l) => new RegExp(`ANCHOR_END:\\s*${name}\\b`).test(l));
  if (start === -1) return lines.filter((l) => !isMark(l)).join("\n");
  return lines
    .slice(start + 1, end > start ? end : lines.length)
    .filter((l) => !isMark(l))
    .join("\n");
}

/* ------------------------------------------------------------------ *
 * AsciiDoc, as far as Pro Git uses it
 * ------------------------------------------------------------------ */

const ADMONITION: Record<string, string> = { NOTE: "Note", TIP: "Tip", WARNING: "Warning", IMPORTANT: "Important", CAUTION: "Caution" };

/** A cross-reference's target, in words: `ch01-getting-started#what_is_git_section` gives `what is git`. */
function refWords(ref: string): string {
  const id = ref.split("#").pop() ?? ref;
  return id.replace(/^_+/, "").replace(/^ch\d+[-_]/, "").replace(/_section$/, "").replace(/[-_]+/g, " ").trim();
}

function asciidocInline(line: string): string {
  return line
    .replace(/\(\(\(.*?\)\)\)/g, "")
    .replace(/\(\((.*?)\)\)/g, "$1")
    .replace(/<<([^,>]+),\s*([^>]+)>>/g, "$2")
    .replace(/<<([^>]+)>>/g, (_, ref: string) => `_${refWords(ref)}_`)
    .replace(/image:([^\s\[:][^\s\[]*)\[([^\]]*)\]/g, (_, src: string, alt: string) => `![${alt.split(",")[0]}](${src})`)
    .replace(/(?:link:)?(https?:\/\/[^\s\[\]<>]+)\[([^\]]*)\]/g, (_, url: string, text: string) => {
      const label = text.replace(/\^$/, "").replace(/,\s*(window|role|opts)=.*$/, "").trim();
      return label ? `[${label}](${url})` : `<${url}>`;
    })
    .replace(/"`(.+?)`"/g, "“$1”")
    .replace(/'`(.+?)`'/g, "‘$1’")
    .replace(/(^|[^\w*])\*(\S(?:[^*\n]*?\S)?)\*(?![\w*])/g, "$1**$2**")
    .replace(/\+\+(.+?)\+\+/g, "$1");
}

/** AsciiDoc to Markdown, covering the constructs Pro Git's source uses. */
export function asciidocToMarkdown(text: string): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  let i = 0;
  let lang = "";
  let admonition = "";
  let inTable = false;
  let tableRows = 0;

  const block = (fence: string): string[] => {
    const body: string[] = [];
    i++;
    while (i < lines.length && lines[i].trim() !== fence) body.push(lines[i++]);
    i++;
    return body;
  };

  while (i < lines.length) {
    const line = lines[i];
    const t = line.trim();

    if (/^\[\[.*\]\]$/.test(t) || /^:[\w-]+!?:/.test(t) || /^(ifdef|ifndef|endif|ifeval)::/.test(t) || /^\/\/(?!\/)/.test(t)) {
      i++;
      continue;
    }
    if (inTable) {
      if (t === "|===") {
        inTable = false;
        out.push("");
      } else if (t.startsWith("|")) {
        const cells = t.slice(1).split(/\s*\|\s*/).map((c) => asciidocInline(c).replace(/\|/g, "\\|"));
        out.push(`| ${cells.join(" | ")} |`);
        if (tableRows++ === 0) out.push(`|${cells.map(() => " --- ").join("|")}|`);
      }
      i++;
      continue;
    }
    if (t === "|===") {
      inTable = true;
      tableRows = 0;
      out.push("");
      i++;
      continue;
    }
    const source = /^\[source(?:,\s*([\w+-]+))?.*\]$/.exec(t);
    if (source) {
      lang = source[1] ?? "";
      i++;
      continue;
    }
    const adm = /^\[(NOTE|TIP|WARNING|IMPORTANT|CAUTION)\]$/.exec(t);
    if (adm) {
      admonition = ADMONITION[adm[1]];
      i++;
      continue;
    }
    if (/^\[[^\]]*\]$/.test(t)) {
      // Other block attributes ([quote], [cols=...]) add nothing a reader needs.
      i++;
      continue;
    }
    if (t === "----" || t === "....") {
      const body = block(t);
      out.push("```" + lang, ...body, "```", "");
      lang = "";
      continue;
    }
    if (t === "++++") {
      block(t);
      continue;
    }
    if (t === "====" || t === "____" || t === "****") {
      const inner = asciidocToMarkdown(block(t).join("\n")).split("\n");
      const label = admonition ? `**${admonition}:** ` : "";
      admonition = "";
      let first = true;
      for (const l of inner) {
        out.push(`> ${first && l.trim() ? label : ""}${l}`);
        if (l.trim()) first = false;
      }
      out.push("");
      continue;
    }
    const oneLine = /^(NOTE|TIP|WARNING|IMPORTANT|CAUTION):\s+(.*)$/.exec(t);
    if (oneLine) {
      out.push(`> **${ADMONITION[oneLine[1]]}:** ${asciidocInline(oneLine[2])}`, "");
      i++;
      continue;
    }
    const heading = /^(={1,6})\s+(\S.*)$/.exec(line);
    if (heading) {
      out.push("", `${"#".repeat(heading[1].length)} ${asciidocInline(heading[2])}`, "");
      i++;
      continue;
    }
    const image = /^image::([^\[]+)\[([^\]]*)\]/.exec(t);
    if (image) {
      out.push("", `![${image[2].split(",")[0]}](${image[1]})`, "");
      i++;
      continue;
    }
    if (/^\.[^\s.]/.test(line)) {
      // A block title. Above a picture it repeats the picture's caption.
      const next = (lines[i + 1] ?? "").trim();
      if (!next.startsWith("image::")) out.push("", `**${asciidocInline(t.slice(1))}**`, "");
      i++;
      continue;
    }
    if (t === "+") {
      out.push("");
      i++;
      continue;
    }
    const bullet = /^(\*{1,4})\s+(.*)$/.exec(t);
    if (bullet) {
      out.push(`${"  ".repeat(bullet[1].length - 1)}- ${asciidocInline(bullet[2])}`);
      i++;
      continue;
    }
    const numbered = /^(\.{1,4})\s+(.*)$/.exec(t);
    if (numbered) {
      out.push(`${"   ".repeat(numbered[1].length - 1)}1. ${asciidocInline(numbered[2])}`);
      i++;
      continue;
    }
    const term = /^(\S.*?)::\s*(.*)$/.exec(t);
    if (term && !/https?:$/.test(term[1])) {
      out.push("", `**${asciidocInline(term[1])}**${term[2] ? ` ${asciidocInline(term[2])}` : ""}`, "");
      i++;
      continue;
    }
    out.push(asciidocInline(line));
    i++;
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

/* ------------------------------------------------------------------ *
 * Markdown to safe HTML
 * ------------------------------------------------------------------ */

export function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export interface Rendered {
  html: string;
  words: number;
}

interface RenderContext {
  /** Relative links and images resolve against this. */
  base: string;
  refs: Map<string, string>;
  /** Paths of the book's own sections, so a link to one stays in the reader. */
  sectionOf?: (url: string) => number | null;
}

/** Raw HTML in a source file, reduced to what a reader needs: pictures, line breaks, and the text. */
function dropHtml(line: string): string {
  return line
    .replace(/<(script|style|template|iframe|object)\b[\s\S]*?<\/\1\s*>/gi, "")
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const src = /\bsrc\s*=\s*["']([^"']+)["']/i.exec(tag);
      const alt = /\balt\s*=\s*["']([^"']*)["']/i.exec(tag);
      return src ? `![${alt ? alt[1] : ""}](${src[1]})` : "";
    })
    .replace(/<Listing\b([^>]*)>/g, (_, attrs: string) => {
      const file = /file-name\s*=\s*"([^"]+)"/.exec(attrs);
      return file ? `**Filename: ${file[1]}**` : "";
    })
    .replace(/<br\s*\/?>/gi, "  \n")
    .replace(/<(https?:\/\/[^>\s]+)>/g, "[$1]($1)")
    .replace(/<\/?[a-zA-Z][^<>]*>/g, "");
}

function inlineMd(text: string, ctx: RenderContext): string {
  const held: string[] = [];
  const hold = (html: string) => `\u0000${held.push(html) - 1}\u0000`;
  // Code spans first: nothing inside one is markup.
  let s = text.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, _ticks: string, code: string) => hold(`<code>${escapeHtml(code.trim())}</code>`));
  s = dropHtml(s);
  const target = (raw: string): { href?: string; section?: number } | null => {
    const first = raw.trim().replace(/^<|>$/g, "").split(/\s+/)[0] ?? "";
    if (!first || first.startsWith("#")) return null;
    const url = resolveUrl(ctx.base, first);
    if (!url) return null;
    const section = ctx.sectionOf ? ctx.sectionOf(url) : null;
    return section !== null && section !== undefined ? { section } : { href: url };
  };
  const link = (label: string, raw: string): string => {
    const to = target(raw);
    const inner = inlineMd(label, ctx);
    if (!to) return inner;
    if (to.section !== undefined) return hold(`<a href="#" data-section="${to.section}">`) + inner + hold("</a>");
    return hold(`<a href="${escapeHtml(to.href!)}" data-ext="1">`) + inner + hold("</a>");
  };
  s = s.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt: string, raw: string) => {
    const url = resolveUrl(ctx.base, (raw.trim().split(/\s+/)[0] ?? "").replace(/^<|>$/g, ""));
    return url && url.startsWith("https:") ? hold(`<img src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" loading="lazy">`) : escapeHtml(alt);
  });
  s = s.replace(/\[((?:[^\[\]]|\[[^\]]*\])+)\]\(([^)]*)\)/g, (_, label: string, raw: string) => link(label, raw));
  s = s.replace(/\[((?:[^\[\]]|\[[^\]]*\])+)\]\[([^\]]*)\]/g, (whole, label: string, id: string) => {
    const ref = ctx.refs.get((id || label).toLowerCase().replace(/\s+/g, " "));
    return ref ? link(label, ref) : label;
  });
  s = s.replace(/\[([^\[\]]+)\](?![\[(:])/g, (whole, label: string) => {
    const ref = ctx.refs.get(label.toLowerCase().replace(/\s+/g, " "));
    return ref ? link(label, ref) : whole;
  });
  s = escapeHtml(s)
    .replace(/\\([\\`*_{}[\]()#+.!&|~-])/g, (_, c: string) => hold(c === "&" ? "&amp;" : c))
    .replace(/\*\*(\S(?:[\s\S]*?\S)?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^\w])__(\S(?:[\s\S]*?\S)?)__(?![\w])/g, "$1<strong>$2</strong>")
    .replace(/\*(\S(?:[^*]*?\S)?)\*/g, "<em>$1</em>")
    .replace(/(^|[^\w])_(\S(?:[^_]*?\S)?)_(?![\w])/g, "$1<em>$2</em>")
    .replace(/~~(\S(?:[\s\S]*?\S)?)~~/g, "<del>$1</del>")
    .replace(/ {2,}\n/g, "<br>");
  // Held pieces may hold others (a link's label with code in it).
  for (let pass = 0; pass < 4 && s.includes("\u0000"); pass++) s = s.replace(/\u0000(\d+)\u0000/g, (_, n: string) => held[Number(n)] ?? "");
  return s;
}

const LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;

function blocks(lines: string[], ctx: RenderContext): string {
  const out: string[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) out.push(`<p>${inlineMd(para.join("\n"), ctx)}</p>`);
    para = [];
  };
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const t = line.trim();
    const fence = /^\s*(```+|~~~+)\s*([^`]*)$/.exec(line);
    if (fence) {
      flush();
      const lang = (fence[2].trim().split(/[\s,{]/)[0] ?? "").toLowerCase();
      const body: string[] = [];
      i++;
      while (i < lines.length && !new RegExp(`^\\s*${fence[1][0]}{${fence[1].length},}\\s*$`).test(lines[i])) body.push(lines[i++]);
      i++;
      // rustdoc hides set-up lines that start with "# "; a reader should not see them either.
      const shown = lang === "rust" ? body.filter((l) => !/^\s*#(\s|$)/.test(l)) : body;
      out.push(`<pre${lang ? ` data-lang="${escapeHtml(lang)}"` : ""}><code>${escapeHtml(shown.join("\n"))}</code></pre>`);
      continue;
    }
    if (!t) {
      flush();
      i++;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(t);
    if (heading) {
      flush();
      const level = Math.min(6, heading[1].length);
      out.push(`<h${level}>${inlineMd(heading[2].replace(/\s*\{#[^}]*\}\s*$/, ""), ctx)}</h${level}>`);
      i++;
      continue;
    }
    if (/^(\*\s*){3,}$|^(-\s*){3,}$|^(_\s*){3,}$/.test(t)) {
      flush();
      out.push("<hr>");
      i++;
      continue;
    }
    if (t.startsWith(">")) {
      flush();
      const inner: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) inner.push(lines[i++].trim().replace(/^>\s?/, ""));
      out.push(`<blockquote>${blocks(inner, ctx)}</blockquote>`);
      continue;
    }
    if (t.includes("|") && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[i + 1])) {
      flush();
      const cells = (row: string) =>
        row.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => inlineMd(c.trim().replace(/\\\|/g, "|"), ctx));
      const head = cells(line);
      i += 2;
      const rows: string[] = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
        rows.push(`<tr>${cells(lines[i++]).map((c) => `<td>${c}</td>`).join("")}</tr>`);
      }
      out.push(`<div class="table"><table><thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table></div>`);
      continue;
    }
    const item = LIST_ITEM.exec(line);
    if (item && (para.length === 0 || item[1].length < 4)) {
      flush();
      const indent = item[1].length;
      const ordered = /\d/.test(item[2]);
      const items: string[][] = [];
      while (i < lines.length) {
        const m = LIST_ITEM.exec(lines[i]);
        if (m && m[1].length <= indent + 1 && /\d/.test(m[2]) === ordered) {
          items.push([m[3]]);
          i++;
        } else if (!lines[i].trim()) {
          // A blank line stays in the item only when indented text follows it.
          const next = lines.slice(i + 1).find((l) => l.trim());
          if (next === undefined || next.search(/\S/) <= indent) break;
          items[items.length - 1].push("");
          i++;
        } else if (lines[i].search(/\S/) > indent || (items.length && !LIST_ITEM.test(lines[i]) && !/^\s*(#{1,6}\s|```|~~~|>)/.test(lines[i]))) {
          const width = Math.min(lines[i].search(/\S/), indent + item[2].length + 1);
          items[items.length - 1].push(lines[i].slice(width > indent ? width : 0));
          i++;
        } else break;
      }
      const tag = ordered ? "ol" : "ul";
      out.push(
        `<${tag}>${items
          .map((body) => {
            const html = blocks(body, ctx);
            const single = /^<p>([\s\S]*)<\/p>$/.exec(html);
            if (single && !single[1].includes("<p>")) return `<li>${single[1]}</li>`;
            // A short item with a list under it reads as one line and its sub-list, not a paragraph.
            const lead = /^<p>((?:(?!<\/?p>)[\s\S])*)<\/p>\n(<[uo]l>[\s\S]*<\/[uo]l>)$/.exec(html);
            return `<li>${lead ? `${lead[1]}\n${lead[2]}` : html}</li>`;
          })
          .join("")}</${tag}>`,
      );
      continue;
    }
    para.push(t);
    i++;
  }
  flush();
  return out.join("\n");
}

/**
 * Template markers some books use around their Markdown: `{{index ...}}`,
 * `{{meta {...}}}`, `{{figure {url: ..., alt: ...}}}`, and quotes written as
 * `{{quote {author: ...}` ... `quote}}`. Figures become pictures and quotes
 * become quotes; the rest is not prose and is dropped.
 */
export function cleanTemplates(markdown: string): string {
  const out: string[] = [];
  let quote: string | null = null;
  for (const line of markdown.split("\n")) {
    const open = /^\{\{quote\s*\{([^}]*)\}\s*$/.exec(line.trim());
    if (open) {
      quote = (/author:\s*"([^"]+)"/.exec(open[1]) ?? [])[1] ?? "";
      continue;
    }
    if (quote !== null && /^quote\}\}\s*$/.test(line.trim())) {
      if (quote) out.push(">", `> — ${quote}`);
      out.push("");
      quote = null;
      continue;
    }
    let text = "";
    // Markers can nest braces, so they are matched by counting, not by a pattern.
    for (let i = 0; i < line.length; ) {
      if (line.startsWith("{{", i)) {
        let depth = 0;
        let j = i;
        for (; j < line.length; j++) {
          if (line[j] === "{") depth++;
          else if (line[j] === "}" && --depth === 0) break;
        }
        while (line[j + 1] === "}") j++;
        const marker = line.slice(i, j + 1);
        const figure = /^\{\{figure\s*\{[^]*?url:\s*"([^"]+)"(?:[^]*?alt:\s*"([^"]*)")?/.exec(marker);
        if (figure) text += `![${figure[2] ?? ""}](${figure[1]})`;
        i = j + 1;
      } else text += line[i++];
    }
    if (quote !== null) out.push(`> ${text}`);
    else if (text.trim() || !line.trim()) out.push(text);
  }
  return out.join("\n");
}

/**
 * Markdown to HTML that is safe to place in the reader. Nothing in the result
 * comes from the source unescaped, and no element carries a script, a style or
 * an event handler.
 */
export function renderMarkdown(markdown: string, base: string, sectionOf?: (url: string) => number | null): Rendered {
  const refs = new Map<string, string>();
  const kept: string[] = [];
  let fence: string | null = null;
  // Comments can span lines; code fences keep theirs.
  // Front matter (--- key: value ---) at the top of a file is for the site that publishes it.
  const text = cleanTemplates(markdown.replace(/\r\n?/g, "\n").replace(/^\uFEFF?---\n[\s\S]*?\n---\n/, "")).replace(/^(```|~~~)[^\n]*\n[\s\S]*?\n\1[^\n]*$|<!--[\s\S]*?-->/gm, (m) => (m.startsWith("<!--") ? "" : m));
  for (const line of text.split("\n")) {
    const f = /^\s*(```+|~~~+)/.exec(line);
    if (f && (!fence || line.trim().startsWith(fence))) fence = fence ? null : f[1];
    if (!fence && !f) {
      const def = /^ {0,3}\[([^\]]+)\]:\s*<?(\S+?)>?(?:\s+["'(].*)?\s*$/.exec(line);
      if (def) {
        refs.set(def[1].toLowerCase().replace(/\s+/g, " "), def[2]);
        continue;
      }
      // Leftover template directives ({{index ...}}, {{#title ...}}) are not prose.
      kept.push(line.replace(/\{\{[^{}\n]{0,300}\}\}/g, ""));
    } else kept.push(line);
  }
  const html = blocks(kept, { base, refs, sectionOf });
  const words = html.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
  return { html, words };
}

/** Minutes to read `words`, at an unhurried technical-reading pace. */
export function minutesFor(words: number): number {
  return Math.max(1, Math.round(words / 200));
}

/* ------------------------------------------------------------------ *
 * A learner's own PDF
 * ------------------------------------------------------------------ */

/** What is wrong with a pasted PDF link, in words the learner can act on; null when it is usable. */
export function pdfLinkProblem(text: string): string | null {
  const value = text.trim();
  if (!value) return "Paste a link to a PDF.";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "That is not a link. It should start with https://";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "That is not a link. It should start with https://";
  return null;
}

/** A readable name for a PDF from its link: the last part of the path, or the site. */
export function nameFromUrl(link: string): string {
  try {
    const url = new URL(link);
    const last = url.pathname.split("/").filter(Boolean).pop();
    let name = last ?? url.hostname;
    try {
      name = decodeURIComponent(name);
    } catch {
      // Keep the undecoded name.
    }
    return name.slice(0, 120);
  } catch {
    return "book.pdf";
  }
}

/**
 * A title to show for a PDF, from its file name: without the extension, the
 * download site some files are stamped with, or underscores for spaces.
 */
export function bookName(file: string): string {
  const name = file
    .replace(/\.pdf$/i, "")
    .replace(/^[_\s]*(?:www\.)?[a-z0-9-]+\.(?:com|org|net|io)[_\s]+/i, "")
    .replace(/[_\s]+/g, " ")
    .trim();
  return name || file;
}

/** True when the bytes start like a PDF. A wrong link usually returns a web page instead. */
export function looksLikePdf(head: Uint8Array): boolean {
  const text = Buffer.from(head.slice(0, 1024)).toString("latin1");
  return text.includes("%PDF-");
}

/* ------------------------------------------------------------------ *
 * Progress
 * ------------------------------------------------------------------ */

/** A local calendar day as `YYYY-MM-DD`. */
export function dayKey(at: Date): string {
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
}

export interface WeekView {
  /** Monday to Sunday: the letter, whether anything was read, whether it is today. */
  days: Array<{ letter: string; read: boolean; today: boolean }>;
  daysRead: number;
  minutes: number;
}

/** This week's reading, Monday first. A day counts once a minute has been read. */
export function weekView(seconds: Readonly<Record<string, number>>, now: Date): WeekView {
  const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
  const days = ["M", "T", "W", "T", "F", "S", "S"].map((letter, i) => {
    const day = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
    const key = dayKey(day);
    return { letter, read: (seconds[key] ?? 0) >= 60, today: key === dayKey(now), secs: seconds[key] ?? 0 };
  });
  return {
    days: days.map(({ letter, read, today }) => ({ letter, read, today })),
    daysRead: days.filter((d) => d.read).length,
    minutes: Math.round(days.reduce((sum, d) => sum + d.secs, 0) / 60),
  };
}

/** Sections finished out of all sections, as a whole percentage. */
export function percentDone(done: number, total: number): number {
  return total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
}

/** Which chapter (depth 0 entry) a section belongs to, counted from 1, and how many there are. */
export function chapterOf(toc: readonly TocEntry[], index: number): { chapter: number; chapters: number } {
  let chapter = 0;
  let chapters = 0;
  toc.forEach((e, i) => {
    if (e.depth === 0) {
      chapters++;
      if (i <= index) chapter = chapters;
    }
  });
  return { chapter: Math.max(1, chapter), chapters: Math.max(1, chapters) };
}
