// @ts-check
/*
 * The Books editor tabs: the catalogue, a book's reader and a PDF's reader.
 * `data-mode` on <body> says which one this tab is.
 *
 * Like the panel, this file decides nothing. The extension host fetches the
 * book, turns it into safe HTML, asks any model and keeps the progress; this
 * file draws what it is sent and reports what the learner does.
 *
 * The page's CSP allows no inline style, so every style is a class or is set
 * through the CSSOM. The only HTML placed without `esc` is a section's body,
 * which the host builds from escaped text (see renderMarkdown in books.ts).
 */
(function () {
  const vscode = acquireVsCodeApi();
  const app = /** @type {HTMLElement} */ (document.getElementById("app"));
  const mode = document.body.dataset.mode || "reader";
  const send = (/** @type {any} */ message) => vscode.postMessage(message);
  const $ = (/** @type {string} */ sel, /** @type {ParentNode} */ root = document) => /** @type {HTMLElement | null} */ (root.querySelector(sel));

  function esc(/** @type {unknown} */ value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  const plural = (/** @type {number} */ n, /** @type {string} */ word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const initials = (/** @type {string} */ title) =>
    title
      .replace(/^(The|An|A) /, "")
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => (w[0] || "").toUpperCase())
      .join("");

  /* ================================================================ *
   * The catalogue
   * ================================================================ */

  /** @type {any} */
  let catalog = null;
  const pick = { category: "", query: "" };
  /** A row whose "Remove" was pressed once and waits to be confirmed. */
  let confirming = "";

  function catalogShell() {
    app.innerHTML = `
      <div class="br">
        <nav class="br-cats" id="cats" aria-label="Categories"></nav>
        <main class="br-main">
          <div class="br-head"><h1>Browse books</h1><span class="muted" id="count" role="status"></span></div>
          <p class="br-lede">Every book here is free and complete, and you read it in this tab. This is a list of titles only: a book is downloaded when you add it, and removing it from your shelf deletes the download.</p>
          <div class="br-tools">
            <input type="search" id="search" placeholder="Search by title or author" aria-label="Search books">
            <select id="catSel" aria-label="Category"></select>
          </div>
          <div id="list"></div>
          <p class="empty-hint" id="none" hidden>No book matches that. Try fewer words, or <button class="link" data-do="clear">clear the search</button>. A book that is not listed can be added as a PDF: <button class="link" data-do="addPdf">choose a PDF file</button>.</p>
        </main>
      </div>`;
    const search = /** @type {HTMLInputElement} */ ($("#search"));
    search.addEventListener("input", () => {
      pick.query = search.value;
      catalogList();
    });
    /** @type {HTMLSelectElement} */ ($("#catSel")).addEventListener("change", (e) => {
      pick.category = /** @type {HTMLSelectElement} */ (e.target).value;
      catalogCats();
      catalogList();
    });
  }

  function catalogCats() {
    const count = (/** @type {string} */ c) => catalog.books.filter((/** @type {any} */ b) => !c || b.category === c).length;
    const rows = [["", "All books"]].concat(catalog.categories.map((/** @type {string} */ c) => [c, c]));
    /** @type {HTMLElement} */ ($("#cats")).innerHTML = rows
      .map(([id, label]) => `<button aria-pressed="${id === pick.category}" data-do="cat" data-id="${esc(id)}"><span>${esc(label)}</span><i>${count(id)}</i></button>`)
      .join("");
    /** @type {HTMLElement} */ ($("#catSel")).innerHTML = rows
      .map(([id, label]) => `<option value="${esc(id)}"${id === pick.category ? " selected" : ""}>${esc(label)} (${count(id)})</option>`)
      .join("");
  }

  function catalogList() {
    const q = pick.query.trim().toLowerCase();
    const onShelf = new Set(catalog.shelf);
    const loading = new Set(catalog.loading);
    let shown = 0;
    const html = catalog.categories
      .map((/** @type {string} */ category, /** @type {number} */ ci) => {
        if (pick.category && pick.category !== category) return "";
        const books = catalog.books.filter(
          (/** @type {any} */ b) => b.category === category && (!q || `${b.title} ${b.author}`.toLowerCase().includes(q)),
        );
        if (!books.length) return "";
        shown += books.length;
        return `<h2 class="br-cat">${esc(category)}</h2><ul class="br-list">${books
          .map((/** @type {any} */ b) => {
            const has = onShelf.has(b.id);
            const busy = loading.has(b.id);
            const problem = catalog.problems[b.id];
            let acts = `<button data-do="add" data-id="${esc(b.id)}" aria-label="Add to shelf: ${esc(b.title)}">Add</button>`;
            if (busy) acts = `<span class="shine" role="status">Downloading…</span>`;
            else if (has && confirming === b.id)
              acts = `<span>Remove it?</span><button data-do="removeYes" data-id="${esc(b.id)}">Remove</button><button class="link" data-do="removeNo">Keep</button>`;
            else if (has)
              acts = `<span class="on-shelf">✓ On shelf</span><button data-do="open" data-id="${esc(b.id)}" aria-label="Read: ${esc(b.title)}">Read</button><button class="link" data-do="remove" data-id="${esc(b.id)}" aria-label="Remove from shelf: ${esc(b.title)}">Remove</button>`;
            return `<li>
              <div class="cover c${ci % 6}" aria-hidden="true">${esc(initials(b.title))}</div>
              <div class="t"><b>${esc(b.title)}</b><small>${esc(b.author)}</small></div>
              <span class="badge here" title="${esc(b.licence)}">${b.format === "pdf" ? "PDF" : "Text"}</span>
              <div class="acts">${acts}</div>
              ${problem && has ? `<p class="row-problem" role="alert">${esc(problem)}</p>` : ""}
            </li>`;
          })
          .join("")}</ul>`;
      })
      .join("");
    /** @type {HTMLElement} */ ($("#list")).innerHTML = html;
    /** @type {HTMLElement} */ ($("#none")).hidden = shown > 0;
    const total = catalog.books.length;
    /** @type {HTMLElement} */ ($("#count")).textContent = shown === total ? `${plural(total, "book")}, all free to read` : `${shown} of ${plural(total, "book")}`;
  }

  function onCatalog(/** @type {any} */ m) {
    const first = !catalog;
    catalog = m;
    if (first) catalogShell();
    if (m.query) {
      pick.query = m.query;
      pick.category = "";
      /** @type {HTMLInputElement} */ ($("#search")).value = m.query;
    }
    catalogCats();
    catalogList();
  }

  function catalogClick(/** @type {HTMLElement} */ el) {
    const id = el.dataset.id || "";
    switch (el.dataset.do) {
      case "cat":
        pick.category = id;
        catalogCats();
        catalogList();
        return window.scrollTo(0, 0);
      case "clear":
        pick.query = "";
        pick.category = "";
        /** @type {HTMLInputElement} */ ($("#search")).value = "";
        catalogCats();
        catalogList();
        return /** @type {HTMLElement} */ ($("#search")).focus();
      case "add":
        return send({ type: "add", id });
      case "open":
        return send({ type: "open", id });
      case "remove":
        confirming = id;
        return catalogList();
      case "removeNo":
        confirming = "";
        return catalogList();
      case "removeYes":
        confirming = "";
        return send({ type: "remove", id });
      case "addPdf":
        return send({ type: "addPdf" });
    }
  }

  /* ================================================================ *
   * A book's reader
   * ================================================================ */

  /** @type {any} The section on screen, as the host sent it. */
  let sec = null;
  /** What has been typed in "say it back", so a redraw of the end box does not eat it. */
  let draft = "";
  let sayError = "";
  /** @type {{ state: string, feedback?: any, problem?: string } | null} */
  let feedback = null;
  let tocOpen = window.innerWidth > 1000;
  let size = 16;
  /** @type {any} An explanation of a selected passage: { text, state, answer, by, problem }. */
  let note = null;
  let toastTimer = 0;

  function toast(/** @type {string} */ text, ms = 6000) {
    const el = $("#toast");
    if (!el) return;
    el.textContent = text;
    window.clearTimeout(toastTimer);
    if (ms) toastTimer = window.setTimeout(() => (el.textContent = ""), ms);
  }

  function setSize(/** @type {number} */ px, report = true) {
    size = Math.max(13, Math.min(24, px));
    document.documentElement.style.setProperty("--rd-size", `${size}px`);
    if (report) send({ type: "size", px: size });
  }

  function tocHtml() {
    return `<h2>${esc(sec.book.title)}</h2><ol>${sec.toc
      .map(
        (/** @type {any} */ e, /** @type {number} */ i) =>
          `<li class="d${Math.min(3, e.depth)}${e.done ? " done" : ""}${i === sec.index ? " here" : ""}"><button data-do="goto" data-index="${i}"${i === sec.index ? ' aria-current="true"' : ""}>${esc(e.title)}</button></li>`,
      )
      .join("")}</ol>`;
  }

  function predictHtml() {
    if (sec.done) return "";
    if (sec.companionState === "writing")
      return `<div class="box" role="status"><span class="lbl">Before you read</span><span class="shine">Writing a question for you to guess at first…</span> <span class="muted">You can start reading; it will appear here.</span></div>`;
    if (sec.companionState === "failed") return `<div class="box"><span class="lbl">Before you read</span><span class="muted">No opening question this time: it could not be written. The section is unchanged.</span></div>`;
    const c = sec.companion;
    if (!c) return "";
    const picked = typeof sec.guess === "number" ? sec.guess : -1;
    return `<div class="box"><span class="lbl">Before you read</span>${esc(c.predict.question)}
      <div class="opts" role="group" aria-label="Your guess">${c.predict.choices
        .map((/** @type {string} */ choice, /** @type {number} */ i) => `<button data-do="guess" data-pick="${i}" aria-pressed="${i === picked}">${esc(choice)}</button>`)
        .join("")}</div>
      ${picked >= 0 ? `<p class="muted fb" role="status">Guess kept. The answer is at the end of this section.</p>` : ""}
    </div>`;
  }

  function feedbackHtml() {
    const saved = sec.note && sec.note.feedback;
    if (feedback && feedback.state === "writing") return `<p class="fb" role="status"><span class="shine">Reading your answer…</span></p>`;
    const f = (feedback && feedback.feedback) || saved;
    if (f)
      return `${f.right ? `<p class="fb"><b>What is right:</b> ${esc(f.right)}</p>` : ""}${f.missed ? `<p class="fb"><b>What is missing:</b> ${esc(f.missed)}</p>` : ""}`;
    if (feedback && feedback.state === "failed") return `<p class="fb muted">Your answer is saved. Feedback could not be written${feedback.problem ? `: ${esc(feedback.problem)}` : "."}</p>`;
    return "";
  }

  function endHtml() {
    const c = sec.companion;
    const picked = typeof sec.guess === "number" ? sec.guess : -1;
    const parts = [];
    if (c) {
      const lead = picked >= 0 ? `You guessed “${esc(c.predict.choices[picked])}”. ` : "";
      parts.push(`<div class="box"><span class="lbl">${picked >= 0 ? "Your guess" : "The opening question"}</span>${picked >= 0 ? "" : `<p class="muted">${esc(c.predict.question)}</p>`}<p class="fb">${lead}${esc(c.predict.reveal)}</p></div>`);
      parts.push(`<div class="box"><span class="lbl">The point in one line</span><p class="oneline">${esc(c.point)}</p></div>`);
    }
    const question = c ? c.sayBack : "What was the point of this section? One or two sentences are enough.";
    if (sec.done) {
      parts.push(`<div class="box done-box" id="doneBox"><span class="lbl">Section finished</span>
        ${sec.note ? `<p>${esc(sec.note.question || question)}</p><p class="said">${esc(sec.note.answer)}</p>${feedbackHtml()}` : `<p class="muted">Finished without an answer.</p>`}
      </div>`);
    } else {
      parts.push(`<div class="box" id="sayBox"><span class="lbl">${c ? "Say it back" : "In your own words"}</span>
        <label for="sayText">${esc(question)}</label>
        <textarea id="sayText" placeholder="In your own words…" data-question="${esc(question)}">${esc(draft)}</textarea>
        <div class="acts"><button class="primary" data-do="saySave">Save and finish the section</button><button class="link" data-do="saySkip">Finish without answering</button></div>
        ${sayError ? `<p class="problem fb" role="alert">${esc(sayError)}</p>` : ""}
        ${sec.ai ? "" : `<p class="muted fb">Your answer is kept with the book. With an AI connected, Miyagi also says what it got right and what it missed.</p>`}
      </div>`);
    }
    return parts.join("");
  }

  function navHtml() {
    const prev = sec.toc[sec.index - 1];
    const next = sec.toc[sec.index + 1];
    return `${prev ? `<button data-do="goto" data-index="${sec.index - 1}">← ${esc(prev.title)}</button>` : ""}${
      next ? `<button class="next${sec.done ? " primary" : ""}" data-do="goto" data-index="${sec.index + 1}">${esc(next.title)} →</button>` : `<span class="next muted">This is the last section.</span>`
    }`;
  }

  function drawSection() {
    const s = sec;
    document.title = s.book.title;
    if (!s.html) {
      app.innerHTML = `<div class="empty">
        <h1>${esc(s.book.title)}</h1>
        ${s.loading ? `<p role="status"><span class="shine">Getting the book's contents…</span></p>` : `<p class="problem" role="alert">${esc(s.error || "This section could not be loaded.")}</p><p><button class="primary" data-do="retry">Try again</button></p>`}
      </div>`;
      if (s.loading) window.setTimeout(() => sec === s && send({ type: "retry" }), 1500);
      return;
    }
    const entry = s.toc[s.index];
    app.innerHTML = `
      <div class="rd${tocOpen ? "" : " no-toc"}" id="rd">
        <nav class="rd-toc" id="toc" aria-label="Contents">${tocHtml()}</nav>
        <div class="rd-main">
          <div class="rd-bar">
            <button data-do="toc" id="tocBtn" aria-pressed="${tocOpen}" title="Show or hide the contents">☰<span class="hide-narrow"> Contents</span></button>
            <span class="where"><b>${esc(s.book.title)} · </b>${esc(entry.title)}</span>
            <span class="left" id="left"></span>
            <button data-do="smaller" aria-label="Smaller text">A−</button>
            <button data-do="bigger" aria-label="Larger text">A+</button>
          </div>
          <div class="rd-prog" aria-hidden="true"><i id="fill"></i></div>
          <article class="rd-col" id="col">
            <div class="rd-kicker">Chapter ${s.chapter} of ${s.chapters} · About ${plural(s.minutes, "minute")}</div>
            <div id="predict">${predictHtml()}</div>
            <div class="rd-text" id="text">${s.html}</div>
            <div class="end" id="end">${endHtml()}</div>
            <div class="rd-nav" id="nav">${navHtml()}</div>
            <p class="rd-credit">${esc(s.book.title)}${s.book.author ? ` by ${esc(s.book.author)}` : ""}${s.book.licence ? ` · ${esc(s.book.licence)}` : ""}${
              s.book.url ? ` · <a href="${esc(s.book.url)}" data-ext="1">The book's own site</a>` : ""
            }</p>
          </article>
        </div>
      </div>
      <div class="sel-pop" id="pop" role="toolbar" aria-label="Selected text"><button class="primary" data-do="selSave">Save for Review</button><button data-do="selExplain">Explain this</button></div>
      <div id="noteHost"></div>
      <div class="toast" id="toast" role="status"></div>`;
    for (const text of s.highlights || []) markText(text);
    setSize(s.size || size, false);
    drawNote();
    window.requestAnimationFrame(() => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo(0, max > 0 ? Math.round((s.scroll || 0) * max) : 0);
      progress();
    });
  }

  function drawNote() {
    const host = $("#noteHost");
    if (!host) return;
    if (!note) return void (host.innerHTML = "");
    let body = `<span class="shine" role="status">Writing an explanation…</span>`;
    if (note.state === "ready") body = `<div class="answer">${esc(note.answer)}</div>`;
    if (note.state === "off") body = `<p class="muted">Explaining a passage needs an AI. Connect one with “Miyagi: Choose AI” in the command palette.</p>`;
    if (note.state === "failed") body = `<p class="problem" role="alert">${esc(note.problem || "The explanation could not be written.")}</p>`;
    host.innerHTML = `<aside class="note" aria-label="Explanation"><span class="lbl">Explained</span><q>${esc(note.text.length > 160 ? `${note.text.slice(0, 160)}…` : note.text)}</q>${body}
      <div class="foot"><span class="muted">${note.state === "ready" && note.by ? `by ${esc(note.by)}` : ""}</span><button data-do="noteClose">Close</button></div></aside>`;
  }

  function progress() {
    const fill = $("#fill");
    if (!fill || !sec) return;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const p = max > 0 ? Math.min(1, window.scrollY / max) : 1;
    fill.style.width = `${Math.round(p * 100)}%`;
    const left = Math.ceil((sec.minutes || 1) * (1 - p));
    const el = $("#left");
    if (el) el.textContent = sec.done ? "Finished" : left > 0 && p < 0.97 ? `${left} min left` : "End of section";
    return p;
  }

  /** Wraps the first place `text` appears in the section in <mark>, across inline elements. */
  function markText(/** @type {string} */ text) {
    const root = $("#text") || $(".textLayer");
    if (!root || !text) return false;
    const nodes = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let full = "";
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      nodes.push({ node: /** @type {Text} */ (n), start: full.length });
      full += /** @type {Text} */ (n).data;
    }
    const pattern = text
      .trim()
      .split(/\s+/)
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("\\s*");
    let found;
    try {
      found = new RegExp(pattern).exec(full);
    } catch {
      return false;
    }
    if (!found) return false;
    const from = found.index;
    const to = from + found[0].length;
    for (const { node, start } of nodes) {
      const end = start + node.data.length;
      if (end <= from || start >= to) continue;
      const a = Math.max(0, from - start);
      const b = Math.min(node.data.length, to - start);
      if (!node.data.slice(a, b).trim()) continue;
      const range = document.createRange();
      range.setStart(node, a);
      range.setEnd(node, b);
      const mark = document.createElement("mark");
      try {
        range.surroundContents(mark);
      } catch {
        // A range that cannot be wrapped is left as it is; the passage is still saved.
      }
    }
    return true;
  }

  function selectedText() {
    const sel = window.getSelection();
    if (!sel || !sel.rangeCount || sel.isCollapsed) return "";
    const root = $("#text") || $(".textLayer");
    if (!root || !root.contains(sel.anchorNode) || !root.contains(sel.focusNode)) return "";
    return sel.toString().replace(/\s+/g, " ").trim();
  }

  function placePop() {
    const pop = $("#pop");
    if (!pop) return;
    const text = selectedText();
    if (!text) return pop.classList.remove("on");
    const sel = /** @type {Selection} */ (window.getSelection());
    const r = sel.getRangeAt(0).getBoundingClientRect();
    pop.classList.add("on");
    const top = r.top - pop.offsetHeight - 6;
    pop.style.top = `${top < 44 ? Math.min(window.innerHeight - pop.offsetHeight - 8, r.bottom + 6) : top}px`;
    pop.style.left = `${Math.max(8, Math.min(window.innerWidth - pop.offsetWidth - 8, r.left))}px`;
  }

  function readerClick(/** @type {HTMLElement} */ el) {
    switch (el.dataset.do) {
      case "retry":
        return send({ type: "retry" });
      case "goto": {
        if (window.innerWidth <= 1000) tocOpen = false;
        return send({ type: "goto", index: Number(el.dataset.index) });
      }
      case "toc": {
        tocOpen = !tocOpen;
        const rd = $("#rd");
        if (rd) rd.classList.toggle("no-toc", !tocOpen);
        el.setAttribute("aria-pressed", String(tocOpen));
        return;
      }
      case "smaller":
        setSize(size - 1);
        return void progress();
      case "bigger":
        setSize(size + 1);
        return void progress();
      case "guess": {
        sec.guess = Number(el.dataset.pick);
        send({ type: "guess", index: sec.index, pick: sec.guess });
        /** @type {HTMLElement} */ ($("#predict")).innerHTML = predictHtml();
        /** @type {HTMLElement} */ ($("#end")).innerHTML = endHtml();
        return;
      }
      case "saySave":
      case "saySkip": {
        const box = /** @type {HTMLTextAreaElement | null} */ ($("#sayText"));
        const answer = el.dataset.do === "saySave" && box ? box.value.trim() : "";
        if (el.dataset.do === "saySave" && answer.length < 3) {
          sayError = "Write a sentence first, or finish without answering.";
          /** @type {HTMLElement} */ ($("#end")).innerHTML = endHtml();
          const again = $("#sayText");
          if (again) again.focus();
          return;
        }
        sayError = "";
        return send({ type: "finish", index: sec.index, answer, question: box ? box.dataset.question : "" });
      }
      case "selSave": {
        const text = selectedText();
        if (!text) return;
        send({ type: "highlight", index: sec ? sec.index : pdf.page, text });
        markText(text);
        /** @type {Selection} */ (window.getSelection()).removeAllRanges();
        return placePop();
      }
      case "selExplain": {
        const text = selectedText();
        if (!text) return;
        note = { text, state: "writing" };
        drawNote();
        send({ type: "explain", index: sec ? sec.index : pdf.page, text });
        /** @type {Selection} */ (window.getSelection()).removeAllRanges();
        return placePop();
      }
      case "noteClose":
        note = null;
        return drawNote();
    }
  }

  function onHighlighted(/** @type {any} */ m) {
    const words = {
      short: "Select a whole sentence to save it.",
      kept: "That passage is already saved.",
      "kept-no-ai": "Saved as a highlight. With an AI connected, Miyagi turns highlights into Review questions.",
      writing: "Saved. Writing a question about it for Review…",
      review: "A question about that passage is now in Review.",
      "kept-failed": `Saved as a highlight. A question could not be written${m.problem ? `: ${m.problem}` : "."}`,
    };
    toast(words[/** @type {keyof typeof words} */ (m.state)] || "Saved.", m.state === "writing" ? 0 : 7000);
  }

  /* ================================================================ *
   * A PDF's reader
   * ================================================================ */

  /** @type {any} */
  const pdf = { doc: null, lib: null, page: 1, pages: 0, zoom: 0, title: "", busy: false, again: false };

  function pdfShell(/** @type {string} */ title) {
    document.title = title;
    app.innerHTML = `
      <div class="pv-bar">
        <span class="name">${esc(title)}</span>
        <button data-do="pvPrev" aria-label="Previous page">←</button>
        <label class="sr" for="pvPage">Page</label><input id="pvPage" type="text" inputmode="numeric" value="${pdf.page}"><span class="muted" id="pvOf">of …</span>
        <button data-do="pvNext" aria-label="Next page">→</button>
        <button data-do="pvOut" aria-label="Zoom out">−</button><button data-do="pvIn" aria-label="Zoom in">+</button>
      </div>
      <div class="rd-prog" aria-hidden="true"><i id="fill"></i></div>
      <div class="pv-wrap" id="wrap"><p class="pv-status" id="pvStatus" role="status"><span class="shine">Opening the PDF…</span></p></div>
      <div class="sel-pop" id="pop" role="toolbar" aria-label="Selected text"><button class="primary" data-do="selSave">Save for Review</button><button data-do="selExplain">Explain this</button></div>
      <div id="noteHost"></div>
      <div class="toast" id="toast" role="status"></div>`;
    /** @type {HTMLInputElement} */ ($("#pvPage")).addEventListener("change", (e) => pdfGo(Number(/** @type {HTMLInputElement} */ (e.target).value)));
  }

  async function onPdf(/** @type {any} */ m) {
    pdf.page = m.page || 1;
    pdf.title = m.book.title;
    pdf.doc = null;
    pdfShell(m.book.title);
    try {
      if (!pdf.lib) {
        // The worker's code is loaded into this page, so no web worker (and no worker CSP) is needed.
        const worker = await import(/** @type {string} */ (document.body.dataset.pdfWorker));
        /** @type {any} */ (globalThis).pdfjsWorker = worker;
        pdf.lib = await import(/** @type {string} */ (document.body.dataset.pdf));
      }
      const res = await fetch(m.src);
      if (!res.ok) throw new Error(`the stored file answered ${res.status}`);
      const data = new Uint8Array(await res.arrayBuffer());
      pdf.doc = await pdf.lib.getDocument({ data, isEvalSupported: false, useSystemFonts: true }).promise;
      pdf.pages = pdf.doc.numPages;
      pdf.page = Math.min(pdf.page, pdf.pages);
      send({ type: "pdfInfo", pages: pdf.pages });
      await pdfDraw();
    } catch (err) {
      // The file is blamed only when the PDF library read it and refused it.
      const name = err && /** @type {any} */ (err).name;
      const why =
        name === "PasswordException"
          ? "This PDF is protected by a password, so Miyagi cannot open it. Save a copy without the password and add that one."
          : name === "InvalidPDFException"
            ? "This file is damaged, or is not a PDF. Check that it opens in another app, then add it again."
            : "Miyagi could not load this PDF. The problem is in Miyagi, not in your file.";
      const wrap = $("#wrap");
      if (wrap) wrap.innerHTML = `<div class="pv-status problem" role="alert"><p>${esc(why)}</p><button data-do="pvRetry">Try again</button></div>`;
      for (const el of document.querySelectorAll(".pv-bar button, .pv-bar input")) /** @type {HTMLButtonElement} */ (el).disabled = true;
      /** @type {HTMLElement} */ ($("#pvOf")).textContent = "";
      send({ type: "pdfFailed", why });
      console.error(err);
    }
  }

  async function pdfDraw() {
    if (!pdf.doc) return;
    // A page asked for while another is drawing is drawn afterwards, once.
    if (pdf.busy) return void (pdf.again = true);
    pdf.busy = true;
    try {
      const wrap = /** @type {HTMLElement} */ ($("#wrap"));
      const page = await pdf.doc.getPage(pdf.page);
      const natural = page.getViewport({ scale: 1 });
      if (!pdf.zoom) pdf.zoom = Math.max(0.5, Math.min(1.6, (wrap.clientWidth - 24) / natural.width));
      const viewport = page.getViewport({ scale: pdf.zoom });
      const ratio = window.devicePixelRatio || 1;
      const holder = document.createElement("div");
      holder.className = "pv-page";
      holder.style.width = `${Math.floor(viewport.width)}px`;
      holder.style.height = `${Math.floor(viewport.height)}px`;
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", `Page ${pdf.page} of ${pdf.pages}`);
      holder.appendChild(canvas);
      const ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"));
      await page.render({ canvasContext: ctx, canvas, viewport, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined }).promise;
      const layer = document.createElement("div");
      layer.className = "textLayer";
      layer.style.setProperty("--scale-factor", String(pdf.zoom));
      layer.style.setProperty("--total-scale-factor", String(pdf.zoom));
      holder.appendChild(layer);
      wrap.replaceChildren(holder);
      try {
        if (pdf.lib.TextLayer) await new pdf.lib.TextLayer({ textContentSource: page.streamTextContent(), container: layer, viewport }).render();
      } catch (err) {
        // Without the text layer the page can still be read; only selecting is lost.
        console.error(err);
      }
      /** @type {HTMLInputElement} */ ($("#pvPage")).value = String(pdf.page);
      /** @type {HTMLElement} */ ($("#pvOf")).textContent = `of ${pdf.pages}`;
      /** @type {HTMLElement} */ ($("#fill")).style.width = `${(pdf.page / pdf.pages) * 100}%`;
      /** @type {HTMLButtonElement} */ ($('[data-do="pvPrev"]')).disabled = pdf.page <= 1;
      /** @type {HTMLButtonElement} */ ($('[data-do="pvNext"]')).disabled = pdf.page >= pdf.pages;
    } finally {
      pdf.busy = false;
      if (pdf.again) {
        pdf.again = false;
        void pdfDraw();
      }
    }
  }

  function pdfGo(/** @type {number} */ n) {
    if (!pdf.doc) return;
    const page = Math.max(1, Math.min(pdf.pages, Math.round(n) || pdf.page));
    const input = /** @type {HTMLInputElement | null} */ ($("#pvPage"));
    if (input) input.value = String(page);
    if (page === pdf.page) return;
    pdf.page = page;
    send({ type: "pdfPage", page });
    window.scrollTo(0, 0);
    void pdfDraw();
  }

  function pdfClick(/** @type {HTMLElement} */ el) {
    switch (el.dataset.do) {
      case "pvRetry":
        return send({ type: "retry" });
      case "pvPrev":
        return pdfGo(pdf.page - 1);
      case "pvNext":
        return pdfGo(pdf.page + 1);
      case "pvOut":
      case "pvIn":
        pdf.zoom = Math.max(0.4, Math.min(3, (pdf.zoom || 1) + (el.dataset.do === "pvIn" ? 0.15 : -0.15)));
        return void pdfDraw();
    }
  }

  /* ================================================================ *
   * Input, and messages from the host
   * ================================================================ */

  document.addEventListener("click", (event) => {
    const target = /** @type {HTMLElement} */ (event.target);
    const link = /** @type {HTMLAnchorElement | null} */ (target.closest("a"));
    if (link) {
      event.preventDefault();
      if (link.dataset.section !== undefined) return send({ type: "goto", index: Number(link.dataset.section) });
      if (link.dataset.ext) return send({ type: "link", url: link.href });
      return;
    }
    const el = /** @type {HTMLElement | null} */ (target.closest("[data-do]"));
    if (!el) return;
    if (mode === "browse") return catalogClick(el);
    readerClick(el);
    pdfClick(el);
  });

  document.addEventListener("input", (event) => {
    const el = /** @type {HTMLTextAreaElement} */ (event.target);
    if (el.id === "sayText") {
      draft = el.value;
      if (sayError) {
        sayError = "";
        const p = $("#sayBox .problem");
        if (p) p.remove();
      }
    }
  });

  // A picture that cannot be loaded is replaced by its description, not a broken box.
  document.addEventListener(
    "error",
    (event) => {
      const img = /** @type {HTMLElement} */ (event.target);
      if (img.tagName !== "IMG" || !img.closest("#text")) return;
      const alt = /** @type {HTMLImageElement} */ (img).alt;
      const p = document.createElement("p");
      p.className = "muted";
      p.textContent = alt ? `[Picture: ${alt}]` : "[A picture that could not be loaded]";
      img.replaceWith(p);
    },
    true,
  );

  let selTimer = 0;
  document.addEventListener("selectionchange", () => {
    window.clearTimeout(selTimer);
    selTimer = window.setTimeout(placePop, 120);
  });
  document.addEventListener("mousedown", (event) => {
    // Pressing a button in the popover must not clear the selection it acts on.
    if (/** @type {HTMLElement} */ (event.target).closest("#pop")) event.preventDefault();
  });

  let lastActive = Date.now();
  let scrollTimer = 0;
  const active = () => (lastActive = Date.now());
  window.addEventListener("scroll", () => {
    active();
    if (!sec || !sec.html) return;
    const p = progress();
    window.clearTimeout(scrollTimer);
    scrollTimer = window.setTimeout(() => send({ type: "scroll", index: sec.index, fraction: p }), 700);
    placePop();
  });
  for (const type of ["keydown", "mousemove", "click", "touchstart"]) document.addEventListener(type, active, { passive: true });
  document.addEventListener("keydown", (event) => {
    if (mode !== "reader" || !pdf.doc) return;
    const el = /** @type {HTMLElement} */ (event.target);
    if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") return;
    if (event.key === "ArrowRight" || event.key === "PageDown") pdfGo(pdf.page + 1);
    if (event.key === "ArrowLeft" || event.key === "PageUp") pdfGo(pdf.page - 1);
  });

  // Reading time: counted only while this tab is in front and something moved in the last minute and a half.
  if (mode === "reader") {
    window.setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - lastActive < 90_000 && (sec ? sec.html : pdf.doc)) send({ type: "tick", seconds: 15 });
    }, 15_000);
  }

  window.addEventListener("message", (event) => {
    const m = event.data;
    switch (m.type) {
      case "catalog":
        return onCatalog(m);
      case "section": {
        const same = sec && sec.book.id === m.book.id && sec.index === m.index;
        if (!same) {
          draft = "";
          sayError = "";
          feedback = null;
          note = null;
        }
        pdf.doc = null;
        sec = m;
        return drawSection();
      }
      case "pdf":
        sec = null;
        return void onPdf(m);
      case "companion": {
        if (!sec || m.index !== sec.index) return;
        sec.companionState = m.state;
        if (m.companion) sec.companion = m.companion;
        const predict = $("#predict");
        if (predict) predict.innerHTML = predictHtml();
        const end = $("#end");
        if (end) end.innerHTML = endHtml();
        return;
      }
      case "finished": {
        if (!sec || m.index !== sec.index) return;
        sec.done = true;
        sec.note = m.note;
        sec.toc = m.toc;
        /** @type {HTMLElement} */ ($("#predict")).innerHTML = "";
        /** @type {HTMLElement} */ ($("#end")).innerHTML = endHtml();
        /** @type {HTMLElement} */ ($("#nav")).innerHTML = navHtml();
        /** @type {HTMLElement} */ ($("#toc")).innerHTML = tocHtml();
        progress();
        const box = $("#doneBox");
        if (box) box.scrollIntoView({ block: "nearest" });
        return;
      }
      case "feedback": {
        if (!sec || m.index !== sec.index) return;
        feedback = m;
        if (m.feedback && sec.note) sec.note.feedback = m.feedback;
        const end = $("#end");
        if (end) end.innerHTML = endHtml();
        return;
      }
      case "highlighted":
        return onHighlighted(m);
      case "explained":
        note = m;
        return drawNote();
    }
  });

  app.innerHTML = `<div class="empty"><p class="muted">Loading…</p></div>`;
  send({ type: "ready" });
})();
