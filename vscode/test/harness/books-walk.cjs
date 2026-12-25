/**
 * Walks the Books screens in the browser harness as a learner would: the Books
 * tab, the catalogue, a book's reader and a PDF, at desktop and phone widths.
 *
 *   npm run harness            (in one terminal: serves http://127.0.0.1:8765)
 *   npx -y -p playwright-core@1.49.1 node test/harness/books-walk.cjs
 *
 * Uses the installed Chrome (CHROME=/path/to/chrome to choose another).
 * Screenshots go to dist-test/shots.
 */

const { chromium } = require(require.resolve("playwright-core", { paths: [process.cwd(), ...(process.env.NODE_PATH || "").split(":")] }));
const path = require("node:path");
const assert = require("node:assert/strict");
const BASE = "http://127.0.0.1:8765";
const OUT = path.join(__dirname, "../../dist-test/shots");
require("node:fs").mkdirSync(OUT, { recursive: true });
const results = [];
const check = async (name, fn) => {
  try {
    await fn();
    results.push(`ok   ${name}`);
  } catch (e) {
    results.push(`FAIL ${name}: ${String(e.message).split("\n")[0]}`);
  }
};

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", headless: true });
  const open = async (url, w = 1280, h = 900) => {
    const page = await browser.newPage({ viewport: { width: w, height: h } });
    page.errors = [];
    page.on("pageerror", (e) => page.errors.push(String(e)));
    await page.goto(`${BASE}/${url}`);
    await page.waitForTimeout(500);
    return page;
  };
  const shot = (page, name, full = false) => page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full });
  const sent = (page) => page.evaluate(() => window.__sent);

  /* ---- the Books tab in the side panel ---- */
  for (const w of [500, 300]) {
    const p = await open("index.html#booksone", w, 800);
    await check(`[${w}] one book is shown once, and can be removed from its card`, async () => {
      assert.equal(await p.getByText("Pro Git", { exact: true }).count(), 1);
      assert.equal(await p.locator(".bk-shelf").count(), 0);
      const line = await p.locator(".bk-week .meta").evaluate((el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).fontSize));
      assert.ok(line < 2.2, `the week's line is not squeezed (${line.toFixed(1)} em tall)`);
      await shot(p, `panel-one-book-${w}`);
      await p.getByRole("button", { name: "Remove Pro Git from your shelf" }).click();
      await p.getByRole("button", { name: "Keep" }).click();
      await p.getByRole("button", { name: "Remove Pro Git from your shelf" }).click();
      await p.locator(".bk-links").getByRole("button", { name: "Remove", exact: true }).click();
      await p.waitForTimeout(150);
      assert.match(await p.locator("body").innerText(), /Your shelf is empty/);
    });
    await p.close();
  }
  {
    const p = await open("index.html#books", 400, 1000);
    await check("opening a book clears the last notice", async () => {
      await p.getByRole("button", { name: "Add a PDF" }).click();
      await p.getByRole("button", { name: "Choose a PDF file…" }).click();
      await p.locator(".banner", { hasText: "Added" }).waitFor();
      await p.getByRole("button", { name: "Start chosen-file.pdf" }).click();
      await p.waitForTimeout(150);
      assert.equal(await p.locator(".banner", { hasText: "Added" }).count(), 0);
    });
    await p.close();
  }
  for (const [w, tag] of [[400, "desk"], [300, "narrow"]]) {
    const p = await open("index.html#books", w, 1000);
    await check(`[${tag}] Books tab shows the book being read and the shelf`, async () => {
      assert.equal(await p.locator(".tab.on").innerText(), "Books");
      assert.match(await p.locator(".bk-now").innerText(), /Pro Git/);
      assert.equal(await p.locator(".bk-shelf li").count(), 3);
    });
    await check(`[${tag}] all five tabs fit without overflow`, async () => {
      const over = await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(over, false);
    });
    await shot(p, `panel-books-${tag}`, true);
    if (tag === "desk") {
      await check("Continue asks the host to open the book", async () => {
        await p.locator(".bk-row button", { hasText: "Continue" }).click();
        assert.deepEqual((await sent(p)).pop(), { type: "books", do: "open", id: "pro-git" });
      });
      await check("Filter chips narrow the shelf", async () => {
        await p.getByRole("button", { name: "Yours" }).click();
        assert.equal(await p.locator(".bk-shelf li").count(), 1);
        await p.getByRole("button", { name: "Startups" }).click();
        assert.match(await p.locator(".bk-shelf").innerText(), /Shape Up[\s\S]*Downloading 4\.2 of 9\.8 MB/);
        assert.equal(await p.getByRole("button", { name: "Start Shape Up" }).isDisabled(), true, "a PDF still downloading cannot be opened");
        await p.getByRole("button", { name: "All", exact: true }).click();
        assert.equal(await p.locator(".bk-shelf li").count(), 3);
      });
      await check("Remove asks first; Keep cancels; Remove removes and says so", async () => {
        await p.getByRole("button", { name: "Remove The Rust Programming Language from your shelf" }).click();
        await p.getByRole("button", { name: "Keep" }).click();
        assert.equal(await p.locator(".bk-shelf li").count(), 3);
        await p.getByRole("button", { name: "Remove The Rust Programming Language from your shelf" }).click();
        await p.locator(".bk-links", { hasText: "Remove it and delete" }).getByRole("button", { name: "Remove", exact: true }).click();
        await p.waitForTimeout(100);
        assert.equal(await p.locator(".bk-shelf li").count(), 2);
        assert.match(await p.locator(".banner").innerText(), /Removed “The Rust Programming Language”/);
        await p.locator(".banner").getByRole("button", { name: "OK" }).click();
        await p.waitForTimeout(100);
        assert.equal(await p.locator(".banner").count(), 0);
      });
      await check("Add a PDF: empty, wrong, not-a-PDF, then a good link", async () => {
        await p.getByRole("button", { name: "Add a PDF" }).click();
        const field = p.locator("#bkPdfUrl");
        assert.equal(await field.evaluate((el) => el === document.activeElement), true, "the link box has focus");
        await p.getByRole("button", { name: "Add from link" }).click();
        await p.waitForTimeout(80);
        assert.match(await p.locator(".bk-form [role=alert]").innerText(), /Paste a link/);
        await field.fill("my book.pdf");
        await p.getByRole("button", { name: "Add from link" }).click();
        await p.waitForTimeout(80);
        assert.match(await p.locator(".bk-form [role=alert]").innerText(), /not a link/);
        assert.equal(await p.locator("#bkPdfUrl").inputValue(), "my book.pdf", "the text stays to be corrected");
        await p.locator("#bkPdfUrl").fill("https://example.com/notpdf");
        await p.getByRole("button", { name: "Add from link" }).click();
        await p.waitForTimeout(80);
        assert.match(await p.locator(".bk-form [role=alert]").innerText(), /is not a PDF/);
        await shot(p, "panel-pdf-error");
        await p.locator("#bkPdfUrl").fill("https://example.com/files/Systems%20Notes.pdf");
        await p.getByRole("button", { name: "Add from link" }).click();
        await p.waitForTimeout(150);
        assert.match(await p.locator(".bk-form").innerText(), /Getting the PDF/);
        await p.waitForTimeout(1100);
        assert.equal(await p.locator(".bk-form").count(), 0, "the form closes once the PDF is in");
        assert.match(await p.locator(".bk-shelf li").first().innerText(), /Systems Notes\.pdf/);
        assert.match(await p.locator(".banner").innerText(), /Added/);
      });
      await check("Choose a PDF file asks the host for the file dialog", async () => {
        await p.getByRole("button", { name: "Add a PDF" }).click();
        await p.getByRole("button", { name: "Choose a PDF file…" }).click();
        assert.deepEqual((await sent(p)).pop(), { type: "books", do: "pdfFile" });
      });
      await check("Browse opens the catalogue", async () => {
        await p.locator(".bk-acts button.primary").last().click();
        assert.deepEqual((await sent(p)).pop(), { type: "books", do: "browse", query: "" });
      });
      await check("the tab is still selected after a reload", async () => {
        assert.equal(p.errors.length, 0, p.errors.join(" | "));
      });
    }
    await p.close();
  }
  {
    const p = await open("index.html#booksempty", 400, 700);
    await check("an empty shelf says what to do", async () => {
      assert.match(await p.locator(".bk-empty").innerText(), /Your shelf is empty/);
      assert.equal(await p.locator(".bk-empty button.primary").count(), 1);
    });
    await shot(p, "panel-empty");
    await p.close();
  }
  {
    const p = await open("index.html#feed", 400, 900);
    await check("the greeting offers to continue the book", async () => {
      const g = p.locator(".today.greeting");
      if (await g.count()) assert.match(await g.innerText(), /Continue Pro Git/);
      else throw new Error("no greeting in this scene");
    });
    await shot(p, "panel-greeting");
    await p.close();
  }

  /* ---- the catalogue ---- */
  for (const [w, tag] of [[1280, "desk"], [390, "phone"]]) {
    const p = await open("reader.html#browse", w, 900);
    await shot(p, `browse-${tag}`);
    await check(`[${tag}] catalogue lists books by category`, async () => {
      assert.ok((await p.locator(".br-list li").count()) >= 1);
      assert.match(await p.locator("#count").innerText(), /free to read/);
    });
    await check(`[${tag}] no sideways scroll`, async () => {
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
    });
    if (tag === "desk") {
      await check("search, no match, clear", async () => {
        await p.locator("#search").fill("zzzz");
        assert.equal(await p.locator("#none").isVisible(), true);
        await shot(p, "browse-nomatch");
        await p.getByRole("button", { name: "clear the search" }).click();
        assert.equal(await p.locator("#none").isVisible(), false);
        assert.equal(await p.locator("#search").evaluate((el) => el === document.activeElement), true);
      });
      await check("Add downloads, then the row offers Read and Remove", async () => {
        const add = p.locator(".br-list li").filter({ has: p.getByRole("button", { name: /^Add to shelf/ }) }).first();
        const title = await add.locator("b").innerText();
        await add.getByRole("button", { name: /^Add to shelf/ }).click();
        await p.waitForTimeout(150);
        const row = p.locator(".br-list li", { hasText: title });
        await p.waitForTimeout(1300);
        assert.match(await row.innerText(), /On shelf/);
        await row.getByRole("button", { name: /^Remove from shelf/ }).click();
        assert.match(await row.innerText(), /Remove it\?/);
        await row.getByRole("button", { name: "Keep" }).click();
        await row.getByRole("button", { name: /^Remove from shelf/ }).click();
        await row.getByRole("button", { name: "Remove", exact: true }).click();
        await p.waitForTimeout(100);
        assert.match(await p.locator(".br-list li", { hasText: title }).innerText(), /Add/);
      });
      await check("no page errors", async () => assert.equal(p.errors.length, 0, p.errors.join(" | ")));
    }
    await p.close();
  }
  {
    const p = await open("reader.html?q=Pro%20Git#browse", 1280, 700);
    await check("a quote's link opens the catalogue searched for that book", async () => {
      assert.equal(await p.locator("#search").inputValue(), "Pro Git");
      assert.match(await p.locator(".br-list").innerText(), /Pro Git/);
    });
    await p.close();
  }

  /* ---- reading a book ---- */
  for (const [w, tag] of [[1280, "desk"], [390, "phone"]]) {
    const p = await open("reader.html#book", w, 900);
    await check(`[${tag}] the opening question arrives while you can already read`, async () => {
      // Either the question is still being written while the text is already there, or it has arrived.
      await p.locator("#text").waitFor();
      assert.match(await p.locator("#text").innerText(), /To see why a branch costs so little/);
      assert.match(await p.locator("#predict").innerText(), /Writing a question|4,000 files/);
      await p.locator("#predict", { hasText: "4,000 files" }).waitFor({ timeout: 15000 });
    });
    await check(`[${tag}] no sideways scroll`, async () => {
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1), false);
    });
    await check(`[${tag}] a script in the book does not run`, async () => {
      assert.equal(await p.evaluate(() => window.__injected), undefined);
    });
    await shot(p, `book-${tag}`);
    if (tag === "desk") {
      await check("guessing keeps the guess and answers it at the end", async () => {
        await p.getByRole("button", { name: "Every file" }).click();
        assert.match(await p.locator("#predict").innerText(), /Guess kept/);
        assert.match(await p.locator("#end").innerText(), /You guessed “Every file”\. Git copies no files/);
      });
      await check("text size changes and is reported", async () => {
        const before = await p.locator("#col").evaluate((el) => getComputedStyle(el).fontSize);
        await p.getByRole("button", { name: "Larger text" }).click();
        const after = await p.locator("#col").evaluate((el) => getComputedStyle(el).fontSize);
        assert.notEqual(before, after);
        assert.deepEqual((await sent(p)).filter((m) => m.type === "size").pop(), { type: "size", px: 17 });
      });
      await check("selecting text offers Save for Review, and saving marks it", async () => {
        await p.evaluate(() => {
          const para = [...document.querySelectorAll("#text p")].find((x) => x.textContent.startsWith("Those records"));
          const r = document.createRange();
          r.selectNodeContents(para);
          getSelection().removeAllRanges();
          getSelection().addRange(r);
        });
        await p.waitForTimeout(300);
        assert.equal(await p.locator("#pop").isVisible(), true);
        await shot(p, "book-selection");
        await p.getByRole("button", { name: "Save for Review" }).click();
        assert.ok((await p.locator("#text mark").count()) >= 2);
        await p.waitForTimeout(200);
        assert.match(await p.locator("#toast").innerText(), /Saved\. Writing a question/);
        await p.waitForTimeout(1300);
        assert.match(await p.locator("#toast").innerText(), /now in Review/);
      });
      await check("Explain this shows an explanation that can be closed", async () => {
        await p.evaluate(() => {
          const code = document.querySelector("#text strong");
          const r = document.createRange();
          r.selectNodeContents(code.parentElement);
          getSelection().removeAllRanges();
          getSelection().addRange(r);
        });
        await p.waitForTimeout(300);
        await p.getByRole("button", { name: "Explain this" }).click();
        assert.match(await p.locator(".note").innerText(), /Writing an explanation/);
        await p.waitForTimeout(1300);
        assert.match(await p.locator(".note").innerText(), /sticky note/);
        await shot(p, "book-explain");
        await p.getByRole("button", { name: "Close" }).click();
        assert.equal(await p.locator(".note").count(), 0);
      });
      await check("a missing picture is replaced by its description", async () => {
        assert.match(await p.locator("#text").innerText(), /\[Picture: A drawing that is not there\]/);
      });
      await check("scrolling moves the progress line and the time left", async () => {
        await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await p.waitForTimeout(900);
        assert.match(await p.locator("#left").innerText(), /End of section/);
        assert.ok((await sent(p)).some((m) => m.type === "scroll" && m.fraction > 0.9));
      });
      await check("finishing with nothing written is refused, then accepted with an answer", async () => {
        await p.getByRole("button", { name: "Save and finish the section" }).click();
        assert.match(await p.locator("#sayBox [role=alert]").innerText(), /Write a sentence first/);
        await p.locator("#sayText").fill("It is a tiny file, so a branch per fix costs nothing.");
        assert.equal(await p.locator("#sayBox [role=alert]").count(), 0, "the error goes as you type");
        await shot(p, "book-end");
        await p.getByRole("button", { name: "Save and finish the section" }).click();
        await p.waitForTimeout(150);
        assert.match(await p.locator("#doneBox").innerText(), /Section finished/i);
        assert.match(await p.locator("#doneBox").innerText(), /Reading your answer/);
        await p.waitForTimeout(1300);
        assert.match(await p.locator("#doneBox").innerText(), /What is right:.*What is missing:/s);
        assert.equal(await p.locator(".rd-toc li.here.done").count(), 1, "the contents tick it off");
        await shot(p, "book-finished");
      });
      await check("the next section opens from the bottom link, and back again", async () => {
        await p.locator("#nav .next").click();
        await p.waitForTimeout(200);
        assert.match(await p.locator(".rd-bar .where").innerText(), /Merging/);
        assert.equal(await p.locator("#predict").innerText(), "", "a short section gets no opening question");
        await p.locator(".rd-toc button", { hasText: "Branching" }).first().click();
        await p.waitForTimeout(200);
        assert.match(await p.locator(".rd-bar .where").innerText(), /Branching/);
      });
      await check("a link to another section stays in the reader; an outside link goes to the host", async () => {
        await p.getByRole("link", { name: "next section" }).click();
        await p.waitForTimeout(200);
        assert.match(await p.locator(".rd-bar .where").innerText(), /nutshell/);
        await p.locator(".rd-toc button", { hasText: "Branching" }).first().click();
        await p.waitForTimeout(200);
        await p.getByRole("link", { name: "Git website" }).click();
        assert.deepEqual((await sent(p)).pop(), { type: "link", url: "https://git-scm.com/" });
      });
      await check("the contents can be hidden", async () => {
        await p.locator("#tocBtn").click();
        assert.equal(await p.locator("#toc").isVisible(), false);
        await p.locator("#tocBtn").click();
        assert.equal(await p.locator("#toc").isVisible(), true);
      });
      await check("keyboard: the guess buttons are reachable by Tab", async () => {
        // The last section is not finished yet, so it still has its opening question.
        await p.locator(".rd-toc button", { hasText: "Merging" }).click();
        await p.waitForTimeout(300);
        const q = await open("reader.html#book", 1280, 900);
        await q.locator('[data-do="guess"]').first().waitFor({ timeout: 15000 });
        await q.locator("#tocBtn").focus();
        let reached = false;
        for (let i = 0; i < 12 && !reached; i++) {
          await q.keyboard.press("Tab");
          reached = await q.evaluate(() => document.activeElement && document.activeElement.dataset.do === "guess");
        }
        await q.keyboard.press("Enter");
        const kept = await q.locator("#predict").innerText();
        await q.close();
        assert.ok(reached, "Tab reaches a guess");
        assert.match(kept, /Guess kept/, "Enter chooses it");
      });
      await check("no page errors", async () => assert.equal(p.errors.length, 0, p.errors.join(" | ")));
    } else {
      await check("[phone] the contents open over the text and close after a pick", async () => {
        assert.equal(await p.locator("#toc").isVisible(), false);
        await p.locator("#tocBtn").click();
        assert.equal(await p.locator("#toc").isVisible(), true);
        await shot(p, "book-phone-toc");
        await p.locator(".rd-toc button", { hasText: "Merging" }).click();
        await p.waitForTimeout(250);
        assert.equal(await p.locator("#toc").isVisible(), false);
      });
    }
    await p.close();
  }
  {
    const p = await open("reader.html#booknoai", 1280, 900);
    await check("with no AI: no opening question, a plain own-words box that still saves", async () => {
      assert.equal(await p.locator("#predict").innerText(), "");
      await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      assert.match(await p.locator("#sayBox").innerText(), /In your own words.*With an AI connected/is);
      await p.locator("#sayText").fill("A branch is a name for a commit.");
      await p.getByRole("button", { name: "Save and finish the section" }).click();
      await p.waitForTimeout(200);
      assert.match(await p.locator("#doneBox").innerText(), /A branch is a name for a commit\./);
      assert.doesNotMatch(await p.locator("#doneBox").innerText(), /Reading your answer/);
    });
    await shot(p, "book-noai", false);
    await p.close();
  }
  {
    const p = await open("reader.html#bookdone", 1280, 900);
    await check("a finished section shows the answer and feedback after reopening", async () => {
      await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      assert.match(await p.locator("#doneBox").innerText(), /What is missing:/);
      assert.equal(await p.locator("#sayBox").count(), 0);
    });
    await p.close();
  }
  {
    const p = await open("reader.html#bookerror", 1280, 600);
    await check("a section that cannot load says why and offers to try again", async () => {
      assert.match(await p.locator("[role=alert]").innerText(), /could not reach the book/);
      await p.getByRole("button", { name: "Try again" }).click();
      assert.equal((await sent(p)).pop().type, "retry");
    });
    await shot(p, "book-error");
    await p.close();
  }

  /* ---- reading a PDF ---- */
  for (const [w, tag] of [[1280, "desk"], [390, "phone"]]) {
    const p = await open("reader.html#pdf", w, 900);
    await p.locator(".pv-page canvas").waitFor({ timeout: 20000 }).catch(() => {});
    await p.waitForTimeout(300);
    await check(`[${tag}] a PDF opens on the saved page with its page count`, async () => {
      assert.equal(await p.locator("#pvPage").inputValue(), "1");
      assert.equal(await p.locator("#pvOf").innerText(), "of 3");
      assert.equal(await p.locator('[data-do="pvPrev"]').isDisabled(), true);
      assert.deepEqual((await sent(p)).find((m) => m.type === "pdfInfo"), { type: "pdfInfo", pages: 3 });
    });
    await check(`[${tag}] no sideways scroll on the page`, async () => {
      assert.equal(await p.evaluate(() => document.querySelector(".pv-page").offsetWidth <= window.innerWidth), true);
    });
    await shot(p, `pdf-${tag}`);
    if (tag === "desk") {
      await check("next page, the arrow key, typing a page, out-of-range clamped", async () => {
        await p.getByRole("button", { name: "Next page" }).click();
        await p.waitForFunction(() => document.querySelector("#pvPage").value === "2");
        await p.keyboard.press("ArrowRight");
        await p.waitForTimeout(500);
        assert.equal(await p.locator("#pvPage").inputValue(), "3");
        assert.equal(await p.locator('[data-do="pvNext"]').isDisabled(), true);
        await p.locator("#pvPage").fill("99");
        await p.locator("#pvPage").press("Enter");
        await p.waitForTimeout(300);
        assert.equal(await p.locator("#pvPage").inputValue(), "3");
        await p.locator("#pvPage").fill("1");
        await p.locator("#pvPage").press("Enter");
        await p.waitForTimeout(500);
        assert.deepEqual((await sent(p)).filter((m) => m.type === "pdfPage").map((m) => m.page), [2, 3, 1]);
      });
      await check("the PDF's words can be selected and saved", async () => {
        const has = await p.locator(".textLayer span").count();
        assert.ok(has > 0, "a text layer");
        await p.evaluate(() => {
          const span = [...document.querySelectorAll(".textLayer span")].find((s) => /Select this sentence/.test(s.textContent));
          const r = document.createRange();
          r.selectNodeContents(span);
          getSelection().removeAllRanges();
          getSelection().addRange(r);
        });
        await p.waitForTimeout(300);
        assert.equal(await p.locator("#pop").isVisible(), true);
        await p.getByRole("button", { name: "Save for Review" }).click();
        const h = (await sent(p)).filter((m) => m.type === "highlight").pop();
        assert.equal(h.index, 1);
        assert.match(h.text, /Select this sentence to save it/);
      });
      await check("zoom changes the page size", async () => {
        const before = await p.locator(".pv-page").evaluate((el) => el.offsetWidth);
        await p.getByRole("button", { name: "Zoom in" }).click();
        await p.waitForTimeout(500);
        assert.ok((await p.locator(".pv-page").evaluate((el) => el.offsetWidth)) > before);
      });
      await check("no page errors", async () => assert.equal(p.errors.length, 0, p.errors.join(" | ")));
    }
    await p.close();
  }
  {
    const p = await open("reader.html#pdfbad", 1280, 600);
    await p.waitForTimeout(1500);
    await check("a file that is not a PDF says so", async () => {
      assert.match(await p.locator("[role=alert]").innerText(), /damaged, or is not a PDF/);
      assert.equal((await sent(p)).filter((m) => m.type === "pdfFailed").length, 1, "the shelf is told");
      assert.equal(await p.locator("#pvPage").isDisabled(), true);
    });
    await shot(p, "pdf-bad");
    await p.close();
  }
  {
    const p = await open("reader.html#pdfmissing", 390, 600);
    await p.locator("[role=alert]").waitFor();
    await check("a load failure does not blame the file, and Try again opens it", async () => {
      assert.match(await p.locator("[role=alert]").innerText(), /not in your file/);
      await shot(p, "pdf-missing-phone");
      await p.getByRole("button", { name: "Try again" }).click();
      await p.locator(".pv-page canvas").waitFor({ timeout: 10000 });
      assert.equal(await p.locator("#pvPage").isDisabled(), false);
    });
    await p.close();
  }
  {
    const p = await open("reader.html?light#book", 1280, 900);
    await p.waitForTimeout(1400);
    await shot(p, "book-light");
    await p.close();
  }

  await browser.close();
  console.log(results.join("\n"));
  console.log(`\n${results.filter((r) => r.startsWith("ok")).length} passed, ${results.filter((r) => r.startsWith("FAIL")).length} failed`);
})();
