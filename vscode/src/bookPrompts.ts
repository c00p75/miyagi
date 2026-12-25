/**
 * What Miyagi asks a model about a book section, and how each reply is checked.
 *
 * The book's text is never rewritten. A model only writes what sits around
 * it: a question to guess at before reading, the point in one line, a question
 * to answer afterwards, feedback on that answer, and a review question from a
 * passage the learner saved. As everywhere, a reply is untrusted: each prompt
 * has a parser that returns a typed value or null.
 *
 * No `vscode` and no I/O.
 */

import type { Prompt } from "./ai.js";
import { buildPrompt, DEPTH_NOTE, JSON_ONLY, extractJson, type Depth } from "./prompts.js";

const obj = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const str = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** A section's text, cut to what a prompt can carry. The cut is at a paragraph, and said. */
export function excerptFor(text: string, max = 7000): string {
  const clean = text.replace(/\n{3,}/g, "\n\n").trim();
  if (clean.length <= max) return clean;
  const cut = clean.lastIndexOf("\n\n", max);
  return `${clean.slice(0, cut > max / 2 ? cut : max)}\n\n[The section continues; this is its first part.]`;
}

/* ------------------------------------------------------------------ *
 * Around a section: guess first, the point, say it back
 * ------------------------------------------------------------------ */

export interface Companion {
  /** Asked before reading. */
  predict: { question: string; choices: string[]; answer: number; reveal: string };
  /** The section's point in one line. */
  point: string;
  /** Asked after reading: uses the point on a new case. */
  sayBack: string;
}

export function companionPrompt(req: { book: string; section: string; text: string; depth: Depth }): Prompt {
  return buildPrompt([
    `I am about to read the section "${req.section}" of the book "${req.book}". Its text is below, between the lines of dashes.`,
    "Write three things that go around the section. Do not rewrite or summarise the section itself.",
    "",
    "1. predict: one question I can guess at BEFORE reading, which the section answers. Ask what happens or what is true in a concrete situation, with a number or a name in it where the section gives one. Give exactly three short choices that someone who has not read it might really believe; one is correct according to the section. The correct choice must not be the longest. Then one sentence, `reveal`, that states the answer as the section gives it.",
    "2. point: the section's main point in one plain sentence I could repeat. At most 22 words.",
    "3. sayBack: one question that makes me USE that point on a new, concrete case (a teammate's claim, a decision, what to do when something breaks). It must not ask me to repeat the point. At most 30 words.",
    "",
    "Rules:",
    "- Use only what this section says. Do not add facts, names or numbers that are not in it.",
    "- Speak to me as \"you\". Do not mention \"the section\", \"the text\" or \"the author\" in the questions.",
    `- ${DEPTH_NOTE[req.depth]}`,
    "",
    "-----",
    excerptFor(req.text),
    "-----",
    "",
    JSON_ONLY,
    '{"predict": {"question": "...", "choices": ["...", "...", "..."], "answer": 0, "reveal": "..."}, "point": "...", "sayBack": "..."}',
  ]);
}

/** Null unless every part is there, the choices differ, and the answer names one of them. */
export function parseCompanion(text: string): Companion | null {
  const o = obj(extractJson(text));
  const p = obj(o.predict);
  const question = str(p.question, 300);
  const reveal = str(p.reveal, 400);
  const choices: string[] = [];
  const seen = new Set<string>();
  for (const raw of Array.isArray(p.choices) ? p.choices : []) {
    const c = str(raw, 160);
    if (!c || seen.has(c.toLowerCase())) return null;
    seen.add(c.toLowerCase());
    choices.push(c);
  }
  const answer = typeof p.answer === "number" && Number.isInteger(p.answer) ? p.answer : -1;
  const point = str(o.point, 240);
  const sayBack = str(o.sayBack, 320);
  if (!question || !reveal || choices.length !== 3 || answer < 0 || answer > 2 || !point || !sayBack) return null;
  return { predict: { question, choices, answer, reveal }, point, sayBack };
}

/* ------------------------------------------------------------------ *
 * Feedback on what the learner said back
 * ------------------------------------------------------------------ */

export interface SayBackFeedback {
  /** What in the answer is right. Empty when nothing is. */
  right: string;
  /** What is missing or wrong. Empty when nothing is. */
  missed: string;
}

export function sayBackPrompt(req: { book: string; section: string; text: string; point: string; question: string; answer: string; depth: Depth }): Prompt {
  return buildPrompt([
    `I have just read the section "${req.section}" of "${req.book}" and answered a question about it in my own words.`,
    req.point ? `The section's point: ${req.point}` : null,
    `The question: ${req.question}`,
    `My answer: ${req.answer}`,
    "",
    "Compare my answer with what the section says. Say what in it is right, in one or two sentences, and what is missing or wrong, in one or two sentences. If nothing is right, leave `right` empty. If nothing is missing, leave `missed` empty. No praise words, no grade.",
    "Use only what the section says.",
    `- ${DEPTH_NOTE[req.depth]}`,
    "",
    "-----",
    excerptFor(req.text, 5000),
    "-----",
    "",
    JSON_ONLY,
    '{"right": "...", "missed": "..."}',
  ]);
}

export function parseSayBack(text: string): SayBackFeedback | null {
  const o = obj(extractJson(text));
  const right = str(o.right, 500);
  const missed = str(o.missed, 500);
  return right || missed ? { right, missed } : null;
}

/* ------------------------------------------------------------------ *
 * A saved passage becomes a review question
 * ------------------------------------------------------------------ */

/** The reply is read with `parseOwnQuestion` from prompts.ts: the same shape as any other question. */
export function highlightQuestionPrompt(req: { book: string; section: string; passage: string; depth: Depth }): Prompt {
  return buildPrompt([
    `While reading "${req.section}" in the book "${req.book}", I saved this passage to be asked about later:`,
    `"${req.passage.replace(/\s+/g, " ").trim().slice(0, 1200)}"`,
    "",
    "Write one multiple-choice question that tests whether I understood this passage.",
    "Rules:",
    "- Put the idea to work in a short concrete situation. Do not ask me to recall the passage's wording, and do not quote it.",
    "- One correct answer and exactly three wrong answers that someone with a real misunderstanding would pick.",
    "- All four about the same length. The correct answer must not be the longest.",
    "- The question must make sense to someone who cannot see the passage.",
    "- Use only what the passage says. Do not add facts that are not in it.",
    `- ${DEPTH_NOTE[req.depth]}`,
    "",
    JSON_ONLY,
    '{"question": "...", "answer": "...", "distractors": ["...", "...", "..."], "explanation": "one or two sentences on why"}',
  ]);
}

/* ------------------------------------------------------------------ *
 * Explaining a passage the learner selected
 * ------------------------------------------------------------------ */

export function explainPassagePrompt(req: { book: string; section: string; passage: string; depth: Depth }): Prompt {
  return buildPrompt([
    `While reading "${req.section}" in the book "${req.book}", I did not follow this passage:`,
    `"${req.passage.replace(/\s+/g, " ").trim().slice(0, 1500)}"`,
    "",
    "Explain it in at most five short sentences. Start from something familiar, define any term you must use, and end with the point in one line.",
    "Reply in plain text: no headings, no lists, no code fence unless you show code.",
    `- ${DEPTH_NOTE[req.depth]}`,
  ]);
}

/** A plain-text reply, trimmed; null when it is empty or far too long to be an explanation. */
export function parseExplanation(text: string): string | null {
  const clean = text.replace(/\r/g, "").trim();
  return clean && clean.length <= 4000 ? clean : null;
}
