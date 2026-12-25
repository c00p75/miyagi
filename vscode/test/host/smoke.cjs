/**
 * Runs inside a real extension host (`npm run test:host`).
 *
 * The unit tests cover the engine, the providers and the hook. This covers the
 * part they cannot: that the extension activates, finds the repository, turns
 * a file an "assistant" just wrote into a lesson, and that the panel opens.
 */
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const vscode = require("vscode");

const until = async (what, check, ms = 20000) => {
  const deadline = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 250));
  }
};

/**
 * Editors differ in whether they forward the test host's console to the
 * terminal that launched them, so the verdict is also written to a file the
 * runner reads.
 */
exports.run = async function run() {
  const report = (text) => {
    if (process.env.MIYAGI_SMOKE_RESULT) require("node:fs").writeFileSync(process.env.MIYAGI_SMOKE_RESULT, text);
  };
  try {
    const line = await check();
    report(line);
    console.log(line);
  } catch (err) {
    report(`FAILED: ${err && err.stack ? err.stack : err}`);
    throw err;
  }
};

async function check() {
  const extension = vscode.extensions.getExtension("georgemsapenda.miyagi-vscode");
  assert.ok(extension, "the extension is installed in this host");
  const api = await extension.activate();

  const commands = await vscode.commands.getCommands(true);
  for (const id of [
    "open", "openBeside", "setup", "review", "unaidedCheck", "recap", "pause", "resume", "explainChanges", "teachBranch", "projectMap",
    "weeklyReport", "tour", "shareWithTeam", "teamReport", "chooseAi", "enableCapture", "disableCapture", "moveToSide", "clearFeed", "settings", "doctor",
  ]) {
    assert.ok(commands.includes(`miyagi.${id}`), `command miyagi.${id} is registered`);
  }

  // VS Code docks the panel in the secondary side bar; forks reserve it and fall back.
  const [major, minor] = vscode.version.split(".").map(Number);
  const isVsCode = /^(Visual Studio Code|Code - OSS|VSCodium)/i.test(vscode.env.appName);
  const expected = isVsCode && (major > 1 || minor >= 106) ? "miyagi.panelSecondary" : "miyagi.panel";
  assert.equal(api.viewId(), expected, `on ${vscode.env.appName} ${vscode.version}`);

  const folder = vscode.workspace.workspaceFolders[0].uri.fsPath;
  const real = await fs.realpath(folder);
  await until("the repository to be found", async () =>
    (await Promise.all(api.roots().map((r) => fs.realpath(r)))).includes(real),
  );
  // The baseline read must finish first, or the new file is taken as part of it.
  await until("the baseline read", () => api.ready());
  assert.deepEqual(api.lessons(), [], "nothing is taught from what was already there");

  await fs.writeFile(
    path.join(folder, "auth.ts"),
    'import bcrypt from "bcrypt";\nexport const hash = (pw: string) => bcrypt.hash(pw, 12);\n',
  );
  // By default a change is held until a stopping point. Nothing yet:
  await new Promise((r) => setTimeout(r, 6000));
  assert.deepEqual(api.lessons(), [], "a card must not arrive mid-task");
  // A commit is that stopping point.
  const { execFileSync } = require("node:child_process");
  const git = (...args) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.t", "-c", "commit.gpgsign=false", ...args], { cwd: folder });
  git("add", "-A");
  git("commit", "-qm", "add auth");
  const lessons = await until("a lesson once the change was committed", () => (api.lessons().length ? api.lessons() : null));
  assert.equal(lessons[0].source, "auth.ts");
  assert.ok(lessons[0].concepts.includes("password-hashing"), JSON.stringify(lessons));

  // The view resolves and renders without throwing, as a side bar view and as a tab.
  await vscode.commands.executeCommand("miyagi.open");
  await vscode.commands.executeCommand("miyagi.openBeside");
  await vscode.commands.executeCommand("miyagi.doctor");
  await vscode.commands.executeCommand("miyagi.weeklyReport");
  await vscode.commands.executeCommand("miyagi.tour");
  await vscode.commands.executeCommand("miyagi.teamReport");
  await vscode.commands.executeCommand("miyagi.unaidedCheck");
  await vscode.commands.executeCommand("miyagi.recap");
  // Books: the tab, the catalogue, and a PDF added from a file and opened in the reader.
  await vscode.commands.executeCommand("miyagi.books");
  await vscode.commands.executeCommand("miyagi.browseBooks");
  const library = api.books();
  const pdf = path.join(folder, "..", "smoke-book.pdf");
  const body = "BT /F1 18 Tf 72 720 Td (Smoke test) Tj ET";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
  ];
  let doc = "%PDF-1.4\n";
  const at = [];
  objs.forEach((o, i) => { at.push(doc.length); doc += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = doc.length;
  doc += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  await fs.writeFile(pdf, doc, "latin1");
  await library.addPdfPath(pdf);
  const added = library.shelfIds().find((id) => id.startsWith("pdf-"));
  assert.ok(added, "the PDF is on the shelf");
  await fs.writeFile(pdf + ".txt", "not a pdf");
  const before = library.shelfIds().length;
  await library.addPdfPath(pdf + ".txt");
  assert.equal(library.shelfIds().length, before, "a file that is not a PDF is refused");
  await library.open(added);
  assert.equal(library.readerOpen(), added, "the reader opened the PDF");
  // The tab has to be allowed to read the stored file, which only a real editor can show.
  const row = () => library.view().shelf.find((r) => r.id === added);
  await until("the PDF to be drawn", () => row().started || row().problem);
  assert.equal(row().problem, "", "the PDF opened without a problem");
  assert.match(row().detail, /page 1 of 1/);
  assert.equal(library.view().note, "", "opening the book clears the notice that it was added");
  assert.equal(library.view().current?.id, added, "an opened PDF is the book being read");
  await library.remove(added);
  assert.ok(!library.shelfIds().includes(added), "removing takes it off the shelf");

  // A catalogue book that comes as a PDF: downloaded from its own site when added, then read here.
  const guide = "the-scrum-guide";
  await library.add(guide);
  const guideRow = () => library.view().shelf.find((r) => r.id === guide);
  assert.equal(guideRow().problem, "", "the catalogue PDF downloaded");
  assert.equal(guideRow().kind, "pdf");
  assert.notEqual(guideRow().group, "mine", "a catalogue PDF keeps its category, not Yours");
  await library.open(guide);
  assert.equal(library.readerOpen(), guide, "the reader opened the catalogue PDF");
  await until("the catalogue PDF to be drawn", () => guideRow().started || guideRow().problem);
  assert.equal(guideRow().problem, "", "the catalogue PDF opened without a problem");
  assert.match(guideRow().detail, /^PDF · page 1 of \d+$/);
  await library.remove(guide);
  assert.ok(!library.shelfIds().includes(guide), "removing the catalogue PDF takes it off the shelf");

  await new Promise((r) => setTimeout(r, 1500));
  return `MIYAGI SMOKE OK ${vscode.env.appName} ${vscode.version} view=${api.viewId()} lessons=${JSON.stringify(lessons)}`;
}
