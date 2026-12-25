# Changelog

## 0.10.2

### Changed

- **Every book in the catalogue is free, complete and read inside Miyagi.** 84 books: 37 shown section by section, and 47 as a PDF from the author's, publisher's or university's own site, downloaded when you add the book. Books that could only be read on their website, or whose download needs a purchase or a sign-up, are gone. New books include Pattern Recognition and Machine Learning, Information Theory, Inference, and Learning Algorithms, Linear Algebra Done Right, Shape Up, Getting Real and Security Engineering.
- A catalogue PDF shows its download in megabytes on the shelf, and opens once it has arrived.
- The book you are reading is shown once, on its own card, with Remove there. The shelf lists your other books.
- "Added … to your shelf" goes away when you open a book.
- In a narrow panel, the line about this week's reading sits under the days instead of being squeezed beside them.

### Fixed

- Miyagi reads only the new lines of its activity log. It used to read the whole log each time a line was added, which could hold up other extensions once the log was large.

## 0.10.1

### Fixed

- PDFs open. The editor was refusing to hand the stored file to the reader, and the message wrongly blamed the PDF.
- A PDF is listed under "Reading now" only once it has opened. One that fails says why on the shelf, with "Try again".
- A PDF's title leaves out underscores, ".pdf" and the name of the site it was downloaded from.

## 0.10.0

### Added

- **Books.** A new Books tab keeps a shelf of books and how far you are in each. Browse free books for programmers and founders by category, or add a PDF from your computer or from a link. Nothing is downloaded until you add a book, and removing it deletes the download.
- Books with an open licence open in an editor tab: contents, text size, time left, and your place kept between sessions. Before a section, guess at a question it answers; at the end, get the point in one line and say it back in your own words (with an AI connected, Miyagi says what your answer got right and what it missed).
- Select a passage to save it for Review (with an AI connected it becomes a question), or to have it explained.
- PDFs open in the same tab, page by page, and remember the page you reached. Words in a PDF can be selected and saved like a book's.
- The greeting offers to continue the book you are reading, and a quote from a book in the list links to it.
- Commands: Miyagi: Open Your Books, Browse Free Books, Add a PDF Book.

## 0.9.6

- The greeting's quote now changes every hour by default instead of once a day. Set how often with `miyagi.coach.quoteEvery`: each time the panel opens, every 15 minutes, every hour, every 4 hours, or once a day.
- "Another" under the quote shows a new one at any time.

## 0.9.5

### Changed

- The daily greeting no longer shows a "Focus:" skill line. The skill to grow next is still in the Grow tab.

## 0.9.4

### Changed

- **206 quotes in the daily greeting**, all on computing, software engineering and building products: Brooks, Dijkstra, Knuth, Perlis's epigrams, Pike, the Zen of Python, The Pragmatic Programmer, Clean Code, Refactoring, Paul Graham, Zero to One, The Lean Startup and more. Each names its book or essay where it has one, and Knuth's line on optimisation is quoted in full.
- While a card is being written, the "Writing this card for your project…" line comes first and the "Did you know" fact sits below it.

## 0.9.3

### Changed

- **Risk cards say who gets hurt and what they lose, in plain words.** The red warning now reads as a short scene anyone can picture, such as someone writing a bio and everyone who opens it losing their account. Words like HTML, script or token are kept for the lesson. A warning that still uses them is written again.
- Security warnings and the five Risk cards' descriptions start with the consequence for a real person, then the technical cause.
- Warnings written before this version are written again the next time you open the card.

## 0.9.2

### Changed

- **Lessons say each thing once.** Each part of a section now has to add something new. The story stops before the outcome, so the question no longer gives away its own answer. The explanation adds what the picture did not show, the one line is the only summary, and saying it back asks you to apply the point rather than repeat it.
- Stories in your project are told as imagined ("Say two people…"), never as something that already happened.
- A comparison's result line is no longer cut off mid-sentence.
- Lessons written before this version are written again the next time you open them.

## 0.9.1

### Changed

- **504 fact-checked "Did you know" facts, up from 214.** Every one was researched against a source and then checked again by a separate reviewer, who confirmed it, corrected a detail or rejected it. About 1 in 12 new facts needed a correction. Every built-in idea and all 49 tools now have their own facts, and 141 general stories cover everything else.
- Retellings of the same event were cut, so each story appears once.
- **A new fact every time.** The panel remembers which facts you have seen and picks one you have not, starting with facts about the card's own idea or tool, then the general stories. Only when you have seen all of them does it start again.

## 0.9.0

### Changed

- **214 researched "Did you know" facts.** The 36 facts written from memory are replaced by 214 that were each checked against a source, whose link sits beside the fact in `vscode/src/facts.ts`. Each is a real event with a consequence and, where possible, a number.
  - Every built-in idea has its own facts, usually three to six.
  - 40 of the 49 tools now have their own facts, for the first time.
  - 29 general stories of software going wrong or right cover everything else.
- A card always shows the same fact. Facts are sent to the panel once, not with every update.

## 0.8.10

### Changed

- **The "Did you know" fact stays long enough to read.** It is held for five to twelve seconds, depending on its length, even when your card's hook is ready sooner. When the hook is ready the row says "Your card is ready." with a "Show it" button, so you can move on at once.

## 0.8.9

### Fixed

- **Every card now shows "Did you know" with the shimmer while its hook is written.** Before, only built-in ideas with a fact of their own did; ideas your AI found, and tools, fell back to an older loading with no shimmer. Those cards now show one of eight sourced facts about software in general, the same one each time for a given card.

## 0.8.8

### Changed

- **A shimmer while a card's hook is written.** Under the "Did you know" fact, two shimmering bars mark where the hook will land, and the "Writing this card for your project…" line carries the same sweep. It stays still when your system asks for reduced motion.

## 0.8.7

### Changed

- **Did you know.** While your AI writes a card's hook, the row now shows a true fact about the idea, such as the 2008 breach that stole 130 million card numbers through SQL injection. There are 28, each with its source noted in `vscode/src/facts.ts`. An idea with no fact keeps the "While you wait" question.

## 0.8.6

### Fixed

- **A card's preview no longer changes under your eyes.** While your AI writes the hook for your project, the row shows what it is doing, step by step, and gives you a question to think about. The hook then fades in. "Open now" is there throughout.
- **Hooks no longer claim things your code does not show.** Your AI must first confirm that the lines really do what the card is about. If they do not, the hook talks about apps in general and the card says it "matched your code by pattern, and may not apply". A hook that says "your app" without that confirmation is thrown away. Hooks written before this version are discarded.
- **"Accepting files from users" no longer fires on ordinary code.** A variable that merely has a `files` or `file` field (`req.files.length`) is not an upload. It now takes a named or indexed file, a file's own properties, or a missing-file check.

## 0.8.5

### Changed

- **Lesson sections start open.** On a card's page all eight sections are expanded, so the lesson reads top to bottom without tapping each one. You can still close a section, and it stays closed.

## 0.8.4

### Changed

- **The greeting's quote stands apart.** The quote and its author sit behind their own thin bar, like a pulled quote, and the box around the greeting is a plain outline.

## 0.8.4

### Changed

- **A card's preview now makes you want to open it.** Expanding a card in the Now list no longer shows a three-part summary. It shows a hook, in one of two styles chosen by the card's type:
  - **A question** on most cards and on tools: a short situation in your app, ending in a question the lesson answers.
  - **The risk** on cards tagged Risk: what goes wrong for a real user, in a red box, so red keeps meaning danger.

  Both are followed by one teasing line and a button that says what you get, such as "Find out why" or "See the trade-off". Your AI writes the hook for your project once, when you first expand the card; Miyagi's built-in line shows meanwhile and without an AI.
- The teaching standard (`docs/TEACHING.md`) now has a section on hooks: true, concrete, about your app, and never giving the answer away.

## 0.8.3

### Changed

- **A shorter greeting.** The "Waiting below…" line is gone; the list underneath already shows what is waiting. The greeting now carries an icon for the time of day: a sun in the morning, sun and cloud in the afternoon, a moon in the evening.

## 0.8.2

### Changed

- **The Now list is a list.** Items are separated by thin lines, without the filled tiles. The item you tap open keeps a faint tint so its preview reads as part of it.

## 0.8.1

### Changed

- **Keep learning, at the end of every lesson.** Further reading is no longer behind a "Go deeper" row. It is always shown after the knowledge check, as tabs by type (Videos, Articles, Sites and Books), each with a count. Your AI is now asked for sites too, such as practice labs and references. Official documentation sits under Sites.

## 0.8.0

### Added

- **Every card opens as a lesson.** Idea cards and tool pages now share one structure of eight sections, each answering one question:
  1. The problem: why does it exist?
  2. The concept: what is it?
  3. How it works
  4. Architecture: where does it fit in your project?
  5. Implementation: how is it used here?
  6. Practical considerations
  7. Application: your turn
  8. Knowledge check

  In each section you do something before you are told: predict what happens, read an error with its parts explained, tap code lines to see why each is there, or do a small task. Each ends with the point in one line and a question that leads to the next section.
- **Depth on the card.** Junior, Mid and Senior switch at the top of every card, for that card only. The sections stay the same; what they say, ask and set as a task changes.
- **Lessons about your project.** Your AI describes your project once per repository (what it does, who uses it, its parts), and every lesson uses that for its stories and examples. A lesson is written once per card and depth, then kept. Without an AI, a shorter built-in lesson shows in the same order.
- **Concepts you can open.** Related concepts appear as chips in the lesson, and a tool's own concepts open as cards.
- **Go deeper.** Each lesson ends with videos, articles and books for its depth. Except for official documentation, each link opens a search for that title, so it never leads to a dead page.
- **Three questions in the list.** Tapping a card in the Now list shows What is it? Where is it in your app? What if it goes wrong?

### Changed

- **One teaching standard.** `docs/TEACHING.md` sets how Miyagi explains, structures lessons, writes questions and handles depth. Every prompt now carries its house style, and `CLAUDE.md` points coding assistants to it.
- A tool's "words" are now called concepts.

## 0.7.3

### Changed

- **A clearer tool page.** It opens with a before and after: your project without the tool and with it, side by side, with the "without" written by your AI for your project. Then:
  - **How it fits** as a timeline.
  - **How it bites** as a card per risk, labelled Security, Cost, Reliability or Setup by your AI.
  - **Prove it works** as a checklist with a copyable command.
- **The links at the bottom** (docs, a question for your AI, remove from the feed) are now full-width rows, each with a one-line hint, and "Why this tool?" is a card with one button.

## 0.7.2

### Changed

- **The day starts with a greeting, not a to-do list.** The Now tab opens with good morning (or afternoon), a quote about the craft that changes daily, what is waiting below, and the one skill to focus on. The × hides it until tomorrow.
- **Questions come after the cards.** "Check what you just saw" sits at the end of the feed: one question for each idea in the last day's cards (up to five), asked after you have read them. Answers count toward review like any other.

## 0.7.1

### Added

- **Cards that talk about your code.** When you open a card, your AI rewrites its hook, "Know this" and "How it bites" around the lines it was seen in, naming your own functions and values instead of a textbook example.
  - Every name in backticks and every "line N" is checked against your lines. A part that mentions something not there is dropped, and Miyagi's general text shows for that part instead.
  - Saved per card and redone only when those lines change, so reopening a card costs nothing.
  - **Show the general lesson** switches back on any card.
  - New setting `miyagi.ai.tailorCards`: `onOpen` (default), `always` (also the first three cards of each change as they arrive), or `off`.

## 0.7.0

### Added

- **Your first five minutes.** Once a day the Now tab opens with three steps:
  1. Recall what is due, with yesterday's misses named.
  2. Read one function you did not write.
  3. The one skill to work on next.

  **Done for today** hides it until tomorrow; **Show Today's First Five Minutes** brings it back.
- **Read it cold.** Miyagi picks a function from the files changed most recently and shows only its name and signature. You say what it does, then the body appears. Your AI compares your prediction with the code: what the name told you, what it hid, and the one line most worth noticing. Without an AI you judge it yourself. "Read code you did not write" is a new skill on the map.
- **Guardrails before you commit.** Staging a change now checks it for what it could cost:
  - a committed env file
  - a secret behind a `NEXT_PUBLIC_`/`VITE_` prefix
  - a service-role key in client code
  - open Firebase rules or a wildcard CORS origin
  - unescaped HTML
  - an unsigned webhook
  - a secret in a log line
  - a 100% trace sample rate
  - a query with no limit
  - an AI call with no output cap
  - a job that runs every minute

  Each finding asks you a question about its line before it shows the answer and the fix, and you can mark it as intended. The idea it is an instance of comes up for review that day. It never blocks a commit.
- **Major version upgrades.** When a dependency jumps a major version (or a 0.x minor), a card asks what you think might break, then your AI explains what changed, where it touches your code, and what to check, with a question you can put on review. Without an AI it points you to the changelog.
- **Mock interview.** Four questions in the Grow tab:
  - two on ideas you hold
  - one on a tool your project uses
  - one "tell me about a time" from your own story

  You type your answers against a soft timer, and each one is judged as an interviewer would. At the end you see what to work on, and ideas that did not land come back for review today.

### Fixed

- Questions from decisions, incidents and saved alternatives disappeared from review after the editor restarted. They are now kept in `~/.miyagi/coach-ideas.json` and registered at startup.

## 0.6.0

### Added

- **Why not another way?** A button on an idea's page. You name another way the code could have been written, or skip, and your AI shows two real alternatives: a short sketch, what each does better, what it would cost in your project, and when it would be the better pick, plus a verdict on the choice that was made and a note on your own idea. One click saves it to your decision log, where it comes back on review.
- **Your project's glossary.** The words that belong to your project, found by your AI from its models, schemas and types (the Dojo's **Find words in this project**) or from one change (**Project words in it**). Each word has a page: guess what it means first, then see the meaning, how the code represents it, the files it lives in, and related words. Add a word to your review and its question comes back like any other. Words are kept per project in `~/.miyagi/glossary.json`, and files the AI was not shown are never listed.

## 0.5.1

### Removed

- **Voice.** "Read it aloud" on cards, the `miyagi.voice.autoRead` and `miyagi.voice.wordsPerMinute` settings, and reading new cards, explanations and walkthrough steps aloud are gone. The system speech engines it used sounded robotic and added little. Remove the two settings from your `settings.json` if you set them; they no longer do anything.

## 0.5.0

Miyagi taught the ideas in the code. This release adds what grows a developer beyond that: the tools a project adopts, reading errors, judging where a change will land, and seeing your own progress. Every new feature asks you to go first, then shows you the answer.

### Added

- **New tool tracks.** When a project adopts one of 49 catalogued tools (Sentry, Stripe, Prisma, Supabase, Zod, Playwright, Docker, FastAPI…), Miyagi notices it from the package, a config file, an environment variable or the setup command. Each tool gets a page: guess what it is for first, then see the job it does, how it fits, how it bites and how to prove it works. Your AI can also show where it is wired into your project. Its 5 or 6 key terms go on spaced review, and you are *conversant* when every term is at green belt.
- **Teach me about…** Type any tool or idea in the Now tab. Tools the catalogue does not know are described by your AI and get the same track.
- **Debugging coach.** When a command fails, in your terminal or your assistant's, a card asks you to read the error first: tap the line that matters, say what broke, then compare your read with the real cause, the fix and a habit for next time. Errors that keep coming back can be turned into a lesson. Reading errors has its own belt.
- **Predict the change.** When Claude Code is given a new task (or when you press the button), say which files it will touch. When the change lands you see what you got right, what you missed, and the surprises.
- **Before you commit.** Stage a large change and you are offered one question about what you are committing. It never blocks the commit.
- **Explain it in your own words.** From green belt up, some review questions ask for a typed answer, judged by your AI. A partly-right answer counts, but the belt holds.
- **Decisions.** Find the design decisions in a change, or log one yourself. Saved decisions come back on review so you can still say why, and copy out as decision records.
- **The Grow tab:**
  - **Going first:** how often you try before your AI explains, week by week.
  - **Your map:** 18 skills across Junior, Mid and Senior, showing what your projects have not asked of you yet, with an exercise in your own project.
  - Tools, decisions, and **learn from something that broke**.
  - **Your story:** what you have done, with interview practice and a Markdown export.
- **New packages** that the catalogue does not know are listed on a change, one click from a lesson.
- A one-time offer to let your AI find ideas and tools in a change when nothing built-in matches.

### Privacy

- The capture hook now also records **failed** commands, keeping up to six scrubbed lines that look like the error. Full output is never kept.
- It also records **that** a new task was given to Claude Code, never what was asked.
- Your own terminal's output is read in memory only while a command runs, and only when it fails.
- New progress lives in `~/.miyagi/growth.json` on your machine.

## 0.4.0

### Added

- **Team mode, with no server.** Share a small summary (ideas and belts only) into a folder in your repository; a team report shows where the team is thin and who to ask.
- **Tour the Ideas in This Codebase**: every idea a repository relies on, in learning order, with the files to start reading.
- **Whole-function context.** Where a language server is running, explanations and exercises are given the function an idea sits in.

### Fixed

- **Commits are now noticed in every editor.** In VS Code neither the git extension nor the file watcher reported them, so held lessons waited for the quiet timer. While anything is held, git is asked directly.

### Verified

- Right-side docking in real VS Code (1.147), and the smoke test in VS Code, Cursor and Antigravity IDE.
- The Ollama provider against a stand-in server speaking its API; the Gemini CLI flags against its own help.

## 0.3.0

Built on what is known about how people learn, and about what goes wrong when an AI does the work: recalling beats rereading, mixed practice beats blocked practice, help that never fades becomes a crutch, and people who let an assistant answer for them retain least.

### Changed

- **XP is paid for recall and unaided work, not for exposure.** An idea merely appearing in your assistant's code no longer pays anything.
- **Recall first.** A question appears without its choices. You answer in your head, tap how sure you are (Sure, Think so, Guessing), and then the choices appear.
- **"Explain in my code" asks you first.** What do you think these lines do? A nudge and a pointer are available before the full explanation, and "Skip, just show me" is always there. Your explanation and the model's are shown together.
- **Cards wait for a stopping point.** New lessons are held until a commit, a test run, or a minute of quiet, instead of arriving mid-task.
- **A weekly goal replaces the daily streak.** "3 of 4 days this week". A week that falls one day short still counts.
- **Review mixes topics.** With a topic chosen, about one question in four still comes from another, labelled as such.
- **Support fades as a belt rises.** From green belt the question comes first and the lesson waits behind a link; at brown and black the idea's hardest question is asked.
- **Black belt needs transfer.** One question about the idea in a different language or framework, before the last step.

### Added

- **Confident misses get an extra review**, and are marked as such: being sure and wrong is the error most likely to return.
- **Practice**, one button per card: a why question, trace it by hand, spot the difference, find the bug, a question on your own code.
- **Your turn**: a five-line follow-up for you to write without the assistant. Miyagi checks the diff to confirm who wrote it, and never writes the code.
- **The unaided check**: about ten questions with every kind of help off, and a plain "7 of 10 without help" beside your belts.
- **When you say you are sure**: how often each level of confidence turned out right.
- **What you got wrong, and what is true**: a journal of misses, confident ones first.
- **Write my own question** on any card, scheduled like the rest.
- **A mirror**: "You opened 6 of the 14 files your assistant changed this week." A description, not a score.
- **Wrap up this session**: say what changed today from memory, then compare with what Miyagi saw.
- **Review after your first commit of the day** (off by default): up to three questions.
- Settings for each of the above.

### Fixed

- Commits are noticed from the repository's own HEAD log as well as from the editor's git extension, which did not report them reliably.

## 0.2.0

### Fixed

- The empty feed no longer says "Nothing to teach yet" while questions are due. It leads with the review.
- A "last change seen" line shows that the watcher is alive and what it made of the last change.
- Uncommitted changes that already existed when the window opened are counted and offered, instead of silently skipped.
- The footer says "Watching 7 projects" instead of listing every name.
- The level title uses dojo ranks (Novice, Apprentice, Practitioner, Adept, Sensei) instead of the terminal-track titles.
- A lesson says which assistant wrote the change, when command capture saw it.
- Folders that are not git repositories are watched file by file.
- The SQL injection pattern catches values wrapped in SQL quotes.
- The capture tests no longer touch the developer's real home directory.

### Added

- **Open Beside the Editor**: the panel as a tab, for editors whose right side bar is taken.
- **Toolbar** on the panel: review, pause, open beside, settings, and a menu with everything else.
- **Status bar item** with the number of questions due.
- **Pause** (30 minutes to tomorrow morning) and **quiet hours**.
- **Topics**: filter the feed, the dojo and review to one shelf; ideas in the chosen topic are taught first.
- **A browsable dojo**: every idea is a button that opens its lesson. Locked ideas can be read.
- **Ask a follow-up** under any explanation.
- **Explain it yourself first**: write what the lines do, then have it judged.
- **Quiz me on my code**: a question about your own lines.
- **Find the bug**: a copy of your code with one line changed. Your file is never touched.
- **What the assistant said**: Claude Code's own words from when it wrote the file. No model call.
- **Walk me through this change**: steps in reading order, each highlighted in the editor.
- **Check it for risks**: up to three real risks in a change, with the line and the fix.
- **Find ideas with AI** (opt-in, rate-limited): lessons for ideas the built-in list does not know.
- **Idea packs**: JSON files in `~/.miyagi/ideas/` add your own ideas.
- **Nine more built-in ideas**: raw HTML injection, rate limiting, transactions, caching, pagination, file uploads, webhooks, React props, background jobs.
- **Explain How This Project Works**: a map of the repository written by your AI.
- **Show My Week**: a report from your history. No model call.
- **Teach Me a Branch or Pull Request**.
- **Ollama** as a provider, for code that must not leave the machine.
- **Read it aloud**, and optional automatic reading.
- **A cost meter**: AI calls and estimated tokens this week.
- **Depth suggestion** when your answers say the current depth is wrong.
- **"Builds on"** links to the idea a card leans on, and lesson cards ordered accordingly.
- **Risk tag** on ideas where a misunderstanding costs data, money or a breach.
- Settings: ignore patterns, excluded repositories, notification level, review reminder, quiet hours, status bar, voice.
- **Show Diagnostics**: what Miyagi found on this machine and why.

### Decided

- No telemetry. The cost meter and the weekly report are computed and kept on your machine.

## 0.1.0

- First version: a side panel that watches git for code your assistant wrote, cards for the ideas in it, "Explain in my code" on your own AI, a review queue, a dojo, and optional command capture for Claude Code and Cursor.
