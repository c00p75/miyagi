/**
 * The learner's shelf, and the two editor tabs that go with it: the reader and
 * the catalogue.
 *
 * The catalogue is a list of titles. A book's text is fetched from its
 * author's repository when the learner adds it, kept in the extension's own
 * storage folder, and deleted when the book is removed. A PDF the learner adds
 * is copied to the same folder and never leaves the machine.
 *
 * What is remembered across projects (the shelf, where each book was left,
 * reading time, saved passages) lives in global state, because a book is read
 * across projects, unlike the feed.
 */

import * as vscode from "vscode";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import * as engine from "./engine.js";
import type { Prompt } from "./ai.js";
import { CATALOG, CATEGORIES } from "./bookCatalog.js";
import {
  bookName,
  chapterOf,
  dayKey,
  loadSection,
  looksLikePdf,
  minutesFor,
  nameFromUrl,
  pdfLinkProblem,
  percentDone,
  renderMarkdown,
  resolveUrl,
  tocFor,
  weekView,
  type CatalogBook,
  type TocEntry,
  type WeekView,
} from "./books.js";
import {
  companionPrompt,
  explainPassagePrompt,
  highlightQuestionPrompt,
  parseCompanion,
  parseExplanation,
  parseSayBack,
  sayBackPrompt,
  type Companion,
  type SayBackFeedback,
} from "./bookPrompts.js";
import { parseOwnQuestion } from "./prompts.js";
import { registerOwnQuestion } from "./ideas.js";
import type { Topic } from "./topics.js";

const KEY = "miyagi.books.v1";
const MAX_TEXT = 3_000_000;
const MAX_PDF = 200 * 1024 * 1024;
const MAX_HIGHLIGHTS = 500;
/** Sections fetched when a book is added. The rest arrive as they are opened, so a 900-section book does not hit its host all at once. */
const PREFETCH = 60;

interface ShelfBook {
  id: string;
  kind: "book" | "pdf" | "link";
  title: string;
  author: string;
  category: string;
  url?: string;
  addedAt: string;
  readAt?: string;
  /** A catalogue book: its contents, the sections finished, and where the learner is. */
  toc?: TocEntry[];
  done: number[];
  at: number;
  scroll: number;
  /** Minutes to read each section, learned as sections are fetched. */
  minutes?: Record<number, number>;
  guesses?: Record<number, number>;
  notes?: Record<number, { question: string; answer: string; feedback?: SayBackFeedback }>;
  /** A PDF: its file in storage, and the page reached. */
  file?: string;
  pages?: number;
  page?: number;
  from?: string;
  /** A book read on its own site: the learner says when it is finished. */
  finished?: boolean;
}

interface Highlight {
  book: string;
  section: number;
  text: string;
  at: string;
  /** The review question made from it, when one was. */
  card?: string;
}

interface Saved {
  version: 1;
  shelf: ShelfBook[];
  /** Seconds read per local day. */
  days: Record<string, number>;
  highlights: Highlight[];
  current?: string;
  textSize?: number;
}

export interface ShelfRow {
  id: string;
  kind: ShelfBook["kind"];
  title: string;
  author: string;
  group: "prog" | "startup" | "mine";
  percent: number;
  detail: string;
  started: boolean;
  finished: boolean;
  /** What "Continue" opens: a section's title and how long it takes, when known. */
  next: { title: string; minutes: number | null } | null;
  /** "Downloading 12 of 104", while it is. */
  busy: string;
  problem: string;
  /** The problem is one that opening the book again may get past. */
  retry: boolean;
}

export interface BooksView {
  current: ShelfRow | null;
  shelf: ShelfRow[];
  week: WeekView;
  highlights: number;
  questions: number;
  said: number;
  catalog: number;
  /** Catalogue titles in lower case, so a quote's source can be matched to a book. */
  titles: string[];
  note: string;
  pdfBusy: boolean;
  pdfError: string;
}

export interface LibraryDeps {
  context: vscode.ExtensionContext;
  /** Asks the learner's AI. `use` is only called with a reply. */
  ask(slot: string, build: () => Promise<Prompt | string>, use: (reply: string, by: string) => string | void | Promise<string | void>): Promise<void>;
  /** Why the last request in a slot failed, when it did. */
  problem(slot: string): string | undefined;
  aiReady(): Promise<boolean>;
  depth(): Promise<engine.Level>;
  push(): void;
}

type FromReader =
  | { type: "ready" }
  | { type: "goto"; index: number }
  | { type: "scroll"; index: number; fraction: number }
  | { type: "guess"; index: number; pick: number }
  | { type: "finish"; index: number; answer?: string; question?: string }
  | { type: "companion"; index: number }
  | { type: "highlight"; index: number; text: string }
  | { type: "explain"; index: number; text: string }
  | { type: "tick"; seconds: number }
  | { type: "size"; px: number }
  | { type: "link"; url: string }
  | { type: "retry" }
  | { type: "pdfInfo"; pages: number }
  | { type: "pdfFailed"; why: string }
  | { type: "pdfPage"; page: number }
  | { type: "add"; id: string }
  | { type: "remove"; id: string }
  | { type: "open"; id: string }
  | { type: "site"; id: string }
  | { type: "addPdf" }
  | { type: "browse" };

/** What the side panel's Books tab can ask for. */
export type FromPanel =
  | { do: "browse"; query?: string }
  | { do: "open"; id: string }
  | { do: "remove"; id: string }
  | { do: "site"; id: string }
  | { do: "finished"; id: string; value: boolean }
  | { do: "pdfFile" }
  | { do: "pdfLink"; url: string }
  | { do: "noteOk" };

const TOPIC: Record<string, Topic> = {
  Security: "Security",
  "Data and databases": "Data",
  "Machine learning": "Data",
  Algorithms: "Data",
  "JavaScript and the web": "Frontend",
  "Start here": "Backend and APIs",
  Python: "Backend and APIs",
  "Rust, Go and C": "Backend and APIs",
  "Systems and networks": "Backend and APIs",
  "Design and architecture": "Backend and APIs",
};

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_TEXT) throw new Error("the file is too large to be a chapter");
  return text;
}

/** A failure in words a learner can act on. */
function megabytes(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb < 10 ? mb.toFixed(1) : String(Math.round(mb));
}

function reason(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  if (/fetch failed|ENOTFOUND|ECONN|EAI_AGAIN|network|timeout|aborted/i.test(text)) return "Miyagi could not reach the book. Check your internet connection and try again.";
  return `It could not be loaded: ${text}.`;
}

/** Whether a book can be the one being read. A PDF counts once it has opened, which is when its pages are known. */
const begun = (b: ShelfBook): boolean => b.kind === "book" || (b.kind === "pdf" && Boolean(b.pages));

export class Library implements vscode.Disposable {
  private saved: Saved;
  private reader: vscode.WebviewPanel | undefined;
  private readerBook: string | null = null;
  private browse: vscode.WebviewPanel | undefined;
  private browseQuery = "";
  private readonly downloads = new Map<string, { done: number; total: number; stop: boolean; bytes?: boolean }>();
  private readonly problems = new Map<string, string>();
  /** PDFs on the shelf that would not open in the reader, and why. */
  private readonly unopened = new Map<string, string>();
  private readonly writing = new Set<string>();
  private note = "";
  private pdfBusy = false;
  private pdfError = "";

  constructor(private readonly deps: LibraryDeps) {
    const raw = deps.context.globalState.get<Saved>(KEY);
    this.saved =
      raw && raw.version === 1 && Array.isArray(raw.shelf)
        ? { version: 1, shelf: raw.shelf, days: raw.days ?? {}, highlights: raw.highlights ?? [], current: raw.current, textSize: raw.textSize }
        : { version: 1, shelf: [], days: {}, highlights: [] };
    // Shelves kept before 0.10.1 show a PDF under its raw file name.
    for (const b of this.saved.shelf) if (b.kind === "pdf" && b.category === "Yours") b.title = bookName(b.title);
  }

  /* ---- storage --------------------------------------------------- */

  private get dir(): vscode.Uri {
    return vscode.Uri.joinPath(this.deps.context.globalStorageUri, "books");
  }

  private file(...parts: string[]): string {
    return path.join(this.dir.fsPath, ...parts);
  }

  private save(): void {
    void this.deps.context.globalState.update(KEY, this.saved);
  }

  private book(id: string | null | undefined): ShelfBook | undefined {
    return id ? this.saved.shelf.find((b) => b.id === id) : undefined;
  }

  private catalogBook(id: string): CatalogBook | undefined {
    return CATALOG.find((b) => b.id === id);
  }

  private changed(): void {
    this.save();
    this.deps.push();
    this.postCatalog();
  }

  /* ---- what the side panel shows --------------------------------- */

  private row(b: ShelfBook): ShelfRow {
    const group: ShelfRow["group"] = b.category === "Yours" ? "mine" : /^(Startups|Teams)/.test(b.category) ? "startup" : "prog";
    const dl = this.downloads.get(b.id);
    const base = { id: b.id, kind: b.kind, title: b.title, author: b.author, group, busy: "", problem: this.problems.get(b.id) ?? this.unopened.get(b.id) ?? "", retry: !this.problems.has(b.id) && this.unopened.has(b.id) };
    if (b.kind === "link") {
      return { ...base, percent: b.finished ? 100 : 0, detail: b.finished ? "Finished" : "Opens in your browser", started: Boolean(b.readAt), finished: Boolean(b.finished), next: null };
    }
    if (b.kind === "pdf") {
      const mine = b.category === "Yours";
      const pages = b.pages ?? 0;
      const page = b.page ?? 0;
      const percent = pages ? percentDone(page, pages) : 0;
      const label = mine ? "Your PDF" : "PDF";
      const detail = pages ? `${label} · page ${Math.max(1, page)} of ${pages}` : mine && b.from ? `Your PDF · from ${b.from}` : mine ? "Your PDF · not started" : b.author;
      const busy = !dl ? "" : dl.total ? `Downloading ${megabytes(dl.done)} of ${megabytes(dl.total)} MB` : dl.done ? `Downloading · ${megabytes(dl.done)} MB so far` : "Downloading…";
      return { ...base, group: mine ? "mine" : base.group, percent, detail, busy, started: page > 0, finished: pages > 0 && page >= pages, next: pages ? { title: `Page ${Math.max(1, page)}`, minutes: null } : null };
    }
    const toc = b.toc ?? [];
    const percent = percentDone(b.done.length, toc.length);
    const at = Math.min(b.at, Math.max(0, toc.length - 1));
    const { chapter, chapters } = chapterOf(toc, at);
    const finished = toc.length > 0 && b.done.length >= toc.length;
    let detail = !toc.length ? "Getting the contents…" : finished ? "Finished" : `Chapter ${chapter} of ${chapters} · ${percent}% read`;
    if (toc.length && !b.readAt) detail = b.author;
    return {
      ...base,
      percent,
      detail,
      started: Boolean(b.readAt),
      finished,
      next: toc.length ? { title: toc[at].title, minutes: b.minutes?.[at] ?? null } : null,
      busy: dl ? (dl.total ? `Downloading ${dl.done} of ${dl.total}` : "Downloading…") : "",
    };
  }

  view(): BooksView {
    const rows = this.saved.shelf.map((b) => this.row(b));
    const byRecent = [...this.saved.shelf].filter((b) => b.readAt && begun(b)).sort((a, b) => (b.readAt ?? "").localeCompare(a.readAt ?? ""));
    const last = this.book(this.saved.current);
    const current = last && begun(last) ? last : byRecent[0];
    return {
      current: current ? this.row(current) : null,
      shelf: rows,
      week: weekView(this.saved.days, new Date()),
      highlights: this.saved.highlights.length,
      questions: this.saved.highlights.filter((h) => h.card).length,
      said: this.saved.shelf.reduce((n, b) => n + Object.keys(b.notes ?? {}).length, 0),
      catalog: CATALOG.length,
      titles: CATALOG.map((b) => b.title.toLowerCase()),
      note: this.note,
      pdfBusy: this.pdfBusy,
      pdfError: this.pdfError,
    };
  }

  /** A message from the side panel's Books tab. */
  async fromPanel(message: FromPanel): Promise<void> {
    switch (message.do) {
      case "browse":
        return this.openBrowse(typeof message.query === "string" ? message.query.slice(0, 120) : "");
      case "open":
        return void (await this.open(String(message.id)));
      case "remove":
        return void (await this.remove(String(message.id)));
      case "site":
        return void (await this.openSite(String(message.id)));
      case "finished": {
        const b = this.book(String(message.id));
        if (b && b.kind === "link") {
          b.finished = Boolean(message.value);
          this.changed();
        }
        return;
      }
      case "pdfFile":
        return void (await this.addPdfFile());
      case "pdfLink":
        return void (await this.addPdfLink(String(message.url ?? "")));
      case "noteOk":
        this.note = "";
        return this.deps.push();
    }
  }

  /* ---- adding and removing --------------------------------------- */

  /** Puts a catalogue book on the shelf. Its text is fetched now, not before. */
  async add(id: string): Promise<void> {
    const entry = this.catalogBook(id);
    if (!entry || this.book(id)) return;
    if (entry.pdf && !entry.source) return this.addCatalogPdf(entry);
    const book: ShelfBook = {
      id,
      kind: entry.source ? "book" : "link",
      title: entry.title,
      author: entry.author,
      category: entry.category,
      url: entry.url,
      addedAt: new Date().toISOString(),
      done: [],
      at: 0,
      scroll: 0,
    };
    this.saved.shelf.unshift(book);
    this.problems.delete(id);
    if (entry.source) this.downloads.set(id, { done: 0, total: 0, stop: false });
    this.changed();
    if (entry.source) await this.download(book, entry);
  }

  /** A catalogue book that comes as one PDF: downloaded now, with its progress shown in megabytes. */
  private async addCatalogPdf(entry: CatalogBook): Promise<void> {
    const file = `${entry.id}.pdf`;
    const book: ShelfBook = { id: entry.id, kind: "pdf", title: entry.title, author: entry.author, category: entry.category, url: entry.url, addedAt: new Date().toISOString(), done: [], at: 0, scroll: 0, file, from: new URL(entry.pdf!).hostname };
    this.saved.shelf.unshift(book);
    this.problems.delete(entry.id);
    const state = { done: 0, total: 0, stop: false, bytes: true };
    this.downloads.set(entry.id, state);
    this.changed();
    try {
      const res = await fetch(entry.pdf!, { redirect: "follow", signal: AbortSignal.timeout(600_000) });
      if (!res.ok || !res.body) throw new Error(`status-${res.status}`);
      state.total = Number(res.headers.get("content-length") ?? 0);
      if (state.total > MAX_PDF) throw new Error("too-large");
      const chunks: Uint8Array[] = [];
      let lastPush = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (state.stop) {
          await reader.cancel();
          return;
        }
        chunks.push(value);
        state.done += value.length;
        if (state.done > MAX_PDF) throw new Error("too-large");
        if (Date.now() - lastPush > 700) {
          lastPush = Date.now();
          this.deps.push();
        }
      }
      const bytes = Buffer.concat(chunks);
      if (!looksLikePdf(bytes)) throw new Error("not-pdf");
      await fs.mkdir(this.dir.fsPath, { recursive: true });
      await fs.writeFile(this.file(file), bytes);
    } catch (err) {
      if (!state.stop) this.problems.set(entry.id, this.bookPdfProblem(err));
    } finally {
      this.downloads.delete(entry.id);
      if (this.book(entry.id)) this.changed();
    }
  }

  private bookPdfProblem(err: unknown): string {
    const text = err instanceof Error ? err.message : String(err);
    const status = /^status-(\d+)$/.exec(text);
    if (status) return `The book's site answered ${status[1]}, so the PDF could not be downloaded. Remove the book and add it again later.`;
    if (text === "not-pdf") return "The book's site sent a web page instead of the PDF. Remove the book and add it again later.";
    if (text === "too-large") return "The PDF is larger than 200 MB, which is more than Miyagi keeps.";
    return "The PDF could not be downloaded. Check your internet connection, then remove the book and add it again.";
  }

  /** The contents first, then every section, so the book can be read offline. */
  private async download(book: ShelfBook, entry: CatalogBook): Promise<void> {
    const state = this.downloads.get(book.id) ?? { done: 0, total: 0, stop: false };
    this.downloads.set(book.id, state);
    try {
      if (!book.toc?.length) {
        const toc = await tocFor(entry.source!, fetchText);
        if (!toc.length) throw new Error("the book's contents list is empty");
        book.toc = toc;
        this.changed();
      }
      const wanted = Math.min(book.toc.length, PREFETCH);
      state.total = wanted;
      await fs.mkdir(this.file(book.id), { recursive: true });
      let next = 0;
      let failed = 0;
      let lastPush = 0;
      const worker = async () => {
        while (!state.stop && next < wanted) {
          const index = next++;
          try {
            await this.section(book, index);
          } catch {
            failed++;
          }
          state.done++;
          if (Date.now() - lastPush > 700) {
            lastPush = Date.now();
            this.deps.push();
          }
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      if (failed && !state.stop) this.problems.set(book.id, `${failed} of ${wanted} sections could not be downloaded. They are fetched again when you open them.`);
    } catch (err) {
      if (!state.stop) this.problems.set(book.id, reason(err));
    } finally {
      this.downloads.delete(book.id);
      if (this.book(book.id)) this.changed();
    }
  }

  async remove(id: string): Promise<void> {
    const book = this.book(id);
    if (!book) return;
    const dl = this.downloads.get(id);
    if (dl) dl.stop = true;
    this.saved.shelf = this.saved.shelf.filter((b) => b.id !== id);
    this.saved.highlights = this.saved.highlights.filter((h) => h.book !== id);
    if (this.saved.current === id) this.saved.current = undefined;
    this.problems.delete(id);
    this.unopened.delete(id);
    if (this.readerBook === id) this.reader?.dispose();
    try {
      await fs.rm(this.file(id), { recursive: true, force: true });
      if (book.file) await fs.rm(this.file(book.file), { force: true });
    } catch {
      // The shelf entry is gone either way.
    }
    this.note = `Removed “${book.title}” and deleted its download.`;
    this.changed();
  }

  private async openSite(id: string): Promise<void> {
    const url = this.book(id)?.url ?? this.catalogBook(id)?.url;
    if (!url || !/^https:\/\//.test(url)) return;
    const book = this.book(id);
    if (book) {
      book.readAt = new Date().toISOString();
      this.changed();
    }
    await vscode.env.openExternal(vscode.Uri.parse(url));
  }

  /* ---- a learner's own PDF --------------------------------------- */

  private async keepPdf(bytes: Uint8Array, title: string, from?: string): Promise<void> {
    if (!looksLikePdf(bytes)) throw new Error("not-pdf");
    const id = `pdf-${Date.now().toString(36)}`;
    await fs.mkdir(this.dir.fsPath, { recursive: true });
    await fs.writeFile(this.file(`${id}.pdf`), bytes);
    this.saved.shelf.unshift({ id, kind: "pdf", title, author: "", category: "Yours", addedAt: new Date().toISOString(), done: [], at: 0, scroll: 0, file: `${id}.pdf`, from });
    this.note = `Added “${title}” to your shelf.`;
  }

  async addPdfFile(): Promise<void> {
    const picked = await vscode.window.showOpenDialog({ canSelectMany: false, openLabel: "Add to shelf", filters: { PDF: ["pdf"] }, title: "Choose a PDF book" });
    if (!picked?.length) return;
    await this.addPdfPath(picked[0].fsPath);
  }

  /** Split from the dialog so the host test can add a file without one. */
  async addPdfPath(file: string): Promise<void> {
    this.pdfError = "";
    this.pdfBusy = true;
    this.deps.push();
    try {
      const stat = await fs.stat(file);
      if (stat.size > MAX_PDF) throw new Error("too-large");
      await this.keepPdf(await fs.readFile(file), bookName(path.basename(file)));
    } catch (err) {
      this.pdfError = this.pdfProblem(err, "That file");
    } finally {
      this.pdfBusy = false;
      this.changed();
    }
  }

  async addPdfLink(link: string): Promise<void> {
    const problem = pdfLinkProblem(link);
    if (problem) {
      this.pdfError = problem;
      return this.deps.push();
    }
    this.pdfError = "";
    this.pdfBusy = true;
    this.deps.push();
    try {
      const res = await fetch(link.trim(), { redirect: "follow", signal: AbortSignal.timeout(120_000) });
      if (!res.ok) throw new Error(`status-${res.status}`);
      if (Number(res.headers.get("content-length") ?? 0) > MAX_PDF) throw new Error("too-large");
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length > MAX_PDF) throw new Error("too-large");
      await this.keepPdf(bytes, bookName(nameFromUrl(link.trim())), new URL(link.trim()).hostname);
    } catch (err) {
      this.pdfError = this.pdfProblem(err, "That link");
    } finally {
      this.pdfBusy = false;
      this.changed();
    }
  }

  private pdfProblem(err: unknown, what: string): string {
    const text = err instanceof Error ? err.message : String(err);
    if (text === "not-pdf") return `${what} is not a PDF. ${what === "That link" ? "It may open a web page about the book instead of the file itself." : "Choose a file that ends in .pdf."}`;
    if (text === "too-large") return `${what} is larger than 200 MB, which is more than Miyagi keeps.`;
    const status = /^status-(\d+)$/.exec(text);
    if (status) return `The site answered ${status[1]} for that link, so there is nothing to download. Open it in a browser to check it.`;
    if (/ENOENT/.test(text)) return "That file is no longer there.";
    return "The PDF could not be downloaded. Check your internet connection and the link, then try again.";
  }

  /* ---- sections -------------------------------------------------- */

  /** One section: from the storage folder when it is there, otherwise fetched and kept. */
  private async section(book: ShelfBook, index: number): Promise<{ markdown: string; base: string }> {
    const cache = this.file(book.id, `${index}.json`);
    try {
      const kept = JSON.parse(await fs.readFile(cache, "utf8")) as { markdown: string; base: string };
      if (typeof kept.markdown === "string" && typeof kept.base === "string") return kept;
    } catch {
      // Not downloaded yet.
    }
    const entry = this.catalogBook(book.id);
    const toc = book.toc?.[index];
    if (!entry?.source || !toc) throw new Error("this section is not in the book");
    const loaded = await loadSection(entry.source, toc, fetchText);
    // Pro Git's contents are read from file names first; the real title is in the file.
    if (loaded.title && entry.source.kind === "progit" && !toc.path.includes("#")) toc.title = loaded.title;
    (book.minutes ??= {})[index] = minutesFor(renderMarkdown(loaded.markdown, loaded.base).words);
    const kept = { markdown: loaded.markdown, base: loaded.base };
    await fs.mkdir(this.file(book.id), { recursive: true });
    await fs.writeFile(cache, JSON.stringify(kept), "utf8");
    return kept;
  }

  private async companionKept(book: ShelfBook, index: number): Promise<Companion | null> {
    try {
      return parseCompanion(await fs.readFile(this.file(book.id, `${index}.companion.json`), "utf8"));
    } catch {
      return null;
    }
  }

  /* ---- the editor tabs ------------------------------------------- */

  private panel(kind: "reader" | "browse", title: string): vscode.WebviewPanel {
    const media = vscode.Uri.joinPath(this.deps.context.extensionUri, "media");
    const panel = vscode.window.createWebviewPanel(
      kind === "reader" ? "miyagi.reader" : "miyagi.books",
      title,
      { viewColumn: vscode.ViewColumn.Active, preserveFocus: false },
      { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [media, this.dir] },
    );
    panel.iconPath = vscode.Uri.joinPath(media, "icon.png");
    const webview = panel.webview;
    const nonce = Array.from({ length: 32 }, () => Math.floor(Math.random() * 36).toString(36)).join("");
    const uri = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(media, name));
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource}`,
      // The PDF library is loaded as a module from the extension's own folder, only when a PDF is opened.
      `script-src 'nonce-${nonce}' ${webview.cspSource}`,
      `img-src ${webview.cspSource} https: data: blob:`,
      `font-src ${webview.cspSource}`,
      `connect-src ${webview.cspSource}`,
    ].join("; ");
    webview.html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${uri("reader.css")}">
<title>Miyagi</title>
</head>
<body data-mode="${kind}" data-pdf="${uri("pdf/pdf.min.mjs")}" data-pdf-worker="${uri("pdf/pdf.worker.min.mjs")}">
<div id="app"></div>
<script nonce="${nonce}" src="${uri("reader.js")}"></script>
</body>
</html>`;
    webview.onDidReceiveMessage((message: FromReader) => void this.fromReader(kind, message));
    return panel;
  }

  openBrowse(query = ""): void {
    this.browseQuery = query;
    if (this.browse) {
      this.browse.reveal(undefined, false);
      return this.postCatalog();
    }
    this.browse = this.panel("browse", "Browse books");
    this.browse.onDidDispose(() => (this.browse = undefined));
  }

  private postCatalog(): void {
    if (!this.browse) return;
    void this.browse.webview.postMessage({
      type: "catalog",
      categories: CATEGORIES,
      books: CATALOG.map((b) => ({ id: b.id, title: b.title, author: b.author, category: b.category, here: Boolean(b.source || b.pdf), format: b.source ? "text" : "pdf", licence: b.licence })),
      shelf: this.saved.shelf.map((b) => b.id),
      loading: [...this.downloads.keys()],
      problems: Object.fromEntries(this.problems),
      query: this.browseQuery,
    });
    this.browseQuery = "";
  }

  /** Opens a book where it was left: the reader for a book or PDF, the browser for the rest. */
  async open(id: string): Promise<void> {
    const book = this.book(id);
    if (!book) return;
    // "Added … to your shelf" has done its work once a book is opened.
    this.note = "";
    if (book.kind === "link") return this.openSite(id);
    if (book.kind === "pdf" && (this.downloads.has(id) || this.problems.has(id))) return;
    this.saved.current = id;
    book.readAt = new Date().toISOString();
    this.save();
    this.readerBook = id;
    if (this.reader) {
      this.reader.title = book.title;
      this.reader.reveal(undefined, false);
      await this.postBook();
    } else {
      this.reader = this.panel("reader", book.title);
      this.reader.onDidDispose(() => {
        this.reader = undefined;
        this.readerBook = null;
      });
    }
    this.deps.push();
  }

  private toReader(message: unknown): void {
    void this.reader?.webview.postMessage(message);
  }

  private async postBook(): Promise<void> {
    const book = this.book(this.readerBook);
    if (!book || !this.reader) return;
    if (book.kind === "pdf") {
      return this.toReader({
        type: "pdf",
        book: { id: book.id, title: book.title },
        // Built from the same folder address the tab was given. That address is not a `file:` one in
        // every editor, and the editor refuses (401) a file whose scheme differs from its folder's.
        src: this.reader.webview.asWebviewUri(vscode.Uri.joinPath(this.dir, book.file ?? "")).toString(),
        page: Math.max(1, book.page ?? 1),
        size: this.saved.textSize ?? 16,
      });
    }
    await this.postSection(book);
  }

  private async postSection(book: ShelfBook): Promise<void> {
    const toc = book.toc ?? [];
    const entry = this.catalogBook(book.id);
    const index = Math.min(Math.max(0, book.at), Math.max(0, toc.length - 1));
    const head = {
      type: "section",
      book: { id: book.id, title: book.title, author: book.author, url: book.url ?? "", licence: entry?.licence ?? "" },
      toc: toc.map((e, i) => ({ title: e.title, depth: e.depth, done: book.done.includes(i) })),
      index,
      size: this.saved.textSize ?? 16,
      ...chapterOf(toc, index),
    };
    if (!toc.length) {
      const busy = this.downloads.has(book.id);
      return this.toReader({ ...head, html: "", error: busy ? "" : this.problems.get(book.id) ?? "The book's contents have not been downloaded yet.", loading: busy });
    }
    let html = "";
    let minutes = 1;
    let text = "";
    try {
      const section = await this.section(book, index);
      const source = entry?.source;
      const where = new Map<string, number>();
      if (source) toc.forEach((e, i) => {
        const url = resolveUrl(source.base, e.path.split("#")[0]);
        if (url && !where.has(url)) where.set(url, i);
      });
      const rendered = renderMarkdown(section.markdown, section.base, (url) => where.get(url.split("#")[0]) ?? null);
      html = rendered.html;
      minutes = minutesFor(rendered.words);
      text = section.markdown;
    } catch (err) {
      return this.toReader({ ...head, html: "", error: reason(err) });
    }
    const ai = await this.deps.aiReady();
    const companion = await this.companionKept(book, index);
    const slot = `book:${book.id}:${index}|companion`;
    this.toReader({
      ...head,
      toc: toc.map((e, i) => ({ title: e.title, depth: e.depth, done: book.done.includes(i) })),
      html,
      minutes,
      scroll: book.scroll,
      highlights: this.saved.highlights.filter((h) => h.book === book.id && h.section === index).map((h) => h.text),
      companion,
      companionState: companion ? "ready" : !ai ? "off" : this.writing.has(slot) ? "writing" : "none",
      guess: book.guesses?.[index] ?? null,
      note: book.notes?.[index] ?? null,
      done: book.done.includes(index),
      ai,
    });
    // Only prose worth a question gets one: a title page or a two-line summary does not.
    if (!companion && ai && text.length > 900 && !book.done.includes(index)) void this.writeCompanion(book, index, text);
  }

  private async writeCompanion(book: ShelfBook, index: number, text: string): Promise<void> {
    const slot = `book:${book.id}:${index}|companion`;
    if (this.writing.has(slot)) return;
    this.writing.add(slot);
    const here = () => this.readerBook === book.id && book.at === index;
    if (here()) this.toReader({ type: "companion", index, state: "writing" });
    let made: Companion | null = null;
    await this.deps.ask(
      slot,
      async () => companionPrompt({ book: book.title, section: book.toc?.[index]?.title ?? "", text, depth: await this.deps.depth() }),
      async (reply) => {
        made = parseCompanion(reply);
        if (!made) return "The questions for this section could not be read.";
        await fs.writeFile(this.file(book.id, `${index}.companion.json`), JSON.stringify(made), "utf8");
      },
    );
    this.writing.delete(slot);
    if (here()) this.toReader({ type: "companion", index, state: made ? "ready" : "failed", companion: made });
  }

  /* ---- messages from the editor tabs ------------------------------ */

  private async fromReader(kind: "reader" | "browse", message: FromReader): Promise<void> {
    try {
      if (kind === "browse") {
        switch (message.type) {
          case "ready":
            return this.postCatalog();
          case "add":
            return void (await this.add(String(message.id)));
          case "remove":
            return void (await this.remove(String(message.id)));
          case "open":
            return void (await this.open(String(message.id)));
          case "site":
            return void (await this.openSite(String(message.id)));
          case "addPdf":
            return void (await vscode.commands.executeCommand("miyagi.addPdf"));
        }
        return;
      }
      const book = this.book(this.readerBook);
      if (!book) return;
      switch (message.type) {
        case "ready":
        case "retry":
          return void (await this.postBook());
        case "browse":
          return this.openBrowse();
        case "goto": {
          const index = Math.round(Number(message.index));
          if (!book.toc || !(index >= 0 && index < book.toc.length)) return;
          book.at = index;
          book.scroll = 0;
          book.readAt = new Date().toISOString();
          this.save();
          this.deps.push();
          return void (await this.postSection(book));
        }
        case "scroll":
          if (Number(message.index) === book.at) {
            book.scroll = Math.max(0, Math.min(1, Number(message.fraction) || 0));
            this.save();
          }
          return;
        case "guess":
          (book.guesses ??= {})[Number(message.index)] = Number(message.pick);
          return this.save();
        case "finish":
          return void (await this.finish(book, Number(message.index), String(message.answer ?? ""), String(message.question ?? "")));
        case "highlight":
          return void (await this.highlight(book, Number(message.index), String(message.text ?? "")));
        case "explain":
          return void (await this.explain(book, Number(message.index), String(message.text ?? "")));
        case "tick": {
          const seconds = Math.max(0, Math.min(60, Number(message.seconds) || 0));
          const key = dayKey(new Date());
          const before = this.saved.days[key] ?? 0;
          this.saved.days[key] = before + seconds;
          this.save();
          // The week strip changes when a day first counts, and each minute after.
          if (Math.floor(before / 60) !== Math.floor((before + seconds) / 60)) this.deps.push();
          return;
        }
        case "size":
          this.saved.textSize = Math.max(13, Math.min(24, Math.round(Number(message.px)) || 16));
          return this.save();
        case "link":
          if (/^https?:\/\//.test(String(message.url))) await vscode.env.openExternal(vscode.Uri.parse(String(message.url)));
          return;
        case "pdfInfo":
          book.pages = Math.max(1, Math.round(Number(message.pages)) || 1);
          book.page = Math.max(1, Math.min(book.pages, book.page ?? 1));
          this.unopened.delete(book.id);
          this.save();
          return this.deps.push();
        case "pdfFailed":
          this.unopened.set(book.id, String(message.why ?? "").slice(0, 300) || "This PDF could not be opened.");
          return this.deps.push();
        case "pdfPage":
          book.page = Math.max(1, Math.min(book.pages ?? 1e6, Math.round(Number(message.page)) || 1));
          book.readAt = new Date().toISOString();
          this.save();
          return this.deps.push();
      }
    } catch (err) {
      console.error("[miyagi] books", err);
    }
  }

  private async finish(book: ShelfBook, index: number, answer: string, question: string): Promise<void> {
    if (!book.toc || !(index >= 0 && index < book.toc.length)) return;
    if (!book.done.includes(index)) book.done.push(index);
    const text = answer.trim().slice(0, 2000);
    if (text) (book.notes ??= {})[index] = { question: question.slice(0, 400), answer: text };
    this.save();
    this.deps.push();
    this.toReader({ type: "finished", index, note: book.notes?.[index] ?? null, toc: book.toc.map((e, i) => ({ title: e.title, depth: e.depth, done: book.done.includes(i) })) });
    if (!text || !(await this.deps.aiReady())) return;
    const slot = `book:${book.id}:${index}|sayBack`;
    this.toReader({ type: "feedback", index, state: "writing" });
    let feedback: SayBackFeedback | null = null;
    const companion = await this.companionKept(book, index);
    await this.deps.ask(
      slot,
      async () => {
        const section = await this.section(book, index);
        return sayBackPrompt({
          book: book.title,
          section: book.toc![index].title,
          text: section.markdown,
          point: companion?.point ?? "",
          question: question || "What was the point of this section?",
          answer: text,
          depth: await this.deps.depth(),
        });
      },
      (reply) => {
        feedback = parseSayBack(reply);
        if (!feedback) return "The feedback could not be read.";
      },
    );
    if (feedback && book.notes?.[index]) {
      book.notes[index].feedback = feedback;
      this.save();
    }
    this.toReader({ type: "feedback", index, state: feedback ? "ready" : "failed", feedback, problem: this.deps.problem(slot) ?? "" });
  }

  private async highlight(book: ShelfBook, index: number, raw: string): Promise<void> {
    const text = raw.replace(/\s+/g, " ").trim().slice(0, 1200);
    if (text.length < 12) return this.toReader({ type: "highlighted", text, state: "short" });
    if (this.saved.highlights.some((h) => h.book === book.id && h.text === text)) return this.toReader({ type: "highlighted", text, state: "kept" });
    const saved: Highlight = { book: book.id, section: index, text, at: new Date().toISOString() };
    this.saved.highlights = [...this.saved.highlights, saved].slice(-MAX_HIGHLIGHTS);
    this.save();
    this.deps.push();
    if (!(await this.deps.aiReady())) return this.toReader({ type: "highlighted", text, state: "kept-no-ai" });
    this.toReader({ type: "highlighted", text, state: "writing" });
    const section = book.kind === "pdf" ? `page ${index}` : book.toc?.[index]?.title ?? "";
    const slot = `book:${book.id}|highlight`;
    let card = "";
    let problem = "";
    await this.deps.ask(
      slot,
      async () => highlightQuestionPrompt({ book: book.title, section, passage: text, depth: await this.deps.depth() }),
      async (reply) => {
        const q = parseOwnQuestion(reply);
        if (!q) return (problem = "The question could not be read.");
        const made = await registerOwnQuestion(
          { conceptId: `book-${book.id}`, title: `${book.title}${section ? `, ${section}` : ""}`.slice(0, 60), topic: TOPIC[book.category] ?? "Tooling" },
          { question: q.question, answer: q.answer, wrong: q.distractors, why: q.explanation },
        );
        if ("problem" in made) return (problem = made.problem);
        await engine.adopt(made.id);
        card = made.id;
      },
    );
    if (card) {
      saved.card = card;
      this.save();
      this.deps.push();
    }
    this.toReader({ type: "highlighted", text, state: card ? "review" : "kept-failed", problem: problem || this.deps.problem(slot) || "" });
  }

  private async explain(book: ShelfBook, index: number, raw: string): Promise<void> {
    const text = raw.replace(/\s+/g, " ").trim().slice(0, 1500);
    if (text.length < 4) return;
    if (!(await this.deps.aiReady())) return this.toReader({ type: "explained", text, state: "off" });
    this.toReader({ type: "explained", text, state: "writing" });
    const slot = `book:${book.id}|explain`;
    let answer: string | null = null;
    let by = "";
    await this.deps.ask(
      slot,
      async () => explainPassagePrompt({ book: book.title, section: book.kind === "pdf" ? `page ${index}` : book.toc?.[index]?.title ?? "", passage: text, depth: await this.deps.depth() }),
      (reply, who) => {
        answer = parseExplanation(reply);
        by = who;
        if (!answer) return "The explanation could not be read.";
      },
    );
    this.toReader({ type: "explained", text, state: answer ? "ready" : "failed", answer, by, problem: this.deps.problem(slot) ?? "" });
  }

  /* ---- for the host test ------------------------------------------ */

  shelfIds(): string[] {
    return this.saved.shelf.map((b) => b.id);
  }

  isDownloading(id: string): boolean {
    return this.downloads.has(id);
  }

  readerOpen(): string | null {
    return this.reader ? this.readerBook : null;
  }

  dispose(): void {
    for (const d of this.downloads.values()) d.stop = true;
    this.reader?.dispose();
    this.browse?.dispose();
  }
}
