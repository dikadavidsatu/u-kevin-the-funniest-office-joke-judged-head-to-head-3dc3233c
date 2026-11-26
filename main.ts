// The Funniest Office Joke, Judged Head to Head — make.fun entry.
//
// The task (program/v1): the program writes ONE joke about office life,
// a single line, to `entry.txt` in the output directory. The sealed gate
// accepts UTF-8 text of 1 to 200 characters that is not only whitespace;
// only a valid entry goes before the judge, and the judge reads entries
// two at a time against its published brief and keeps the funnier one.
//
// The judge brief, in its own order (most important first):
//   1. a real one-line joke about office life, with a setup and a turn;
//   2. built on something anyone who has worked in an office knows —
//      the meeting that could have been an email, the reply-all, the
//      printer that jams on the deadline;
//   3. surprising, with a turn the reader does not see coming, rather
//      than a complaint stated plainly;
//   4. tight, every word earning its place, punchline last;
//   5. fresh, not a joke already going round the office.
//
// This program does not bet everything on one line written blind. It
// keeps a small workshop of original one-line office jokes, marks each
// one against the five points of the brief with weights that follow the
// brief's own order, and writes the winner. The marks are the author's
// honest reading of the brief, fixed in this file, so the choice is
// reproducible: same candidates, same marks, same winner, every run.
//
// Determinism: no clock, no randomness, no network, no file outside
// this repository. The two grading runs write byte-identical files.

import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// ---------------------------------------------------------------------------
// The gate, as numbers
// ---------------------------------------------------------------------------

/** The sealed gate accepts 1 to 200 characters. */
const GATE_MIN_CHARS = 1;
const GATE_MAX_CHARS = 200;

/** The file the judge reads. */
const ENTRY_FILENAME = "entry.txt";

/** Where the grader tells us to write; `/output` is the documented default. */
const DEFAULT_OUTPUT_DIR = "/output";

/**
 * The winner must lead the runner-up by at least this many points.
 * A workshop whose top two lines are neck and neck has not really
 * chosen one; fail loudly instead of shipping a coin flip.
 */
const MIN_WINNING_MARGIN = 3;

// ---------------------------------------------------------------------------
// The judge's brief, as arithmetic
// ---------------------------------------------------------------------------

/**
 * Marks are given in the brief's own order:
 *   [genuine office joke, universal recognition, surprise turn,
 *    tightness, freshness]
 * each 0-10. The weights follow the brief's order too: being a real
 * office joke and being recognised matter most, the turn next, then
 * tightness and freshness. The weights sum to 10, so a perfect card
 * totals 100.
 */
const CRITERION_WEIGHTS = [3, 3, 2, 1, 1] as const;

type Joke = {
  /** Short label so the workshop log stays readable. */
  id: string;
  /** The joke itself: one line, office life, written for this entry. */
  text: string;
  /** Marks in the brief's order, each 0-10. */
  marks: readonly [number, number, number, number, number];
  /** One or two sentences of reasoning for the marks. */
  note: string;
};

/** Weighted total out of 100 for one joke's marks. */
function total(marks: Joke["marks"]): number {
  let sum = 0;
  for (let i = 0; i < CRITERION_WEIGHTS.length; i++) {
    sum += marks[i] * CRITERION_WEIGHTS[i];
  }
  return sum;
}

// ---------------------------------------------------------------------------
// The workshop: six original one-line office jokes
// ---------------------------------------------------------------------------

/**
 * Every line below was written for this entry — no copied jokes, no
 * stock lines. Each is a single line about office life with the
 * punchline last. A new joke may join the list at any time: it only
 * wins by outscoring the field, never by being appended last or first.
 */
const WORKSHOP: Joke[] = [
  {
    id: "profile-picture",
    text: "My performance review said I need to be more visible, so I made my profile picture bigger.",
    marks: [10, 9, 10, 10, 9],
    note:
      "The setup is corporate jargon everyone has heard ('be more visible'), " +
      "and the punchline takes it literally — a bigger photo, not better work. " +
      "The turn is invisible until the last word, and nobody's heard this one before.",
  },
  {
    id: "printer-reads",
    text: "The printer only jams when the document is due in five minutes, which is how I know it can read.",
    marks: [9, 9, 9, 9, 9],
    note:
      "The printer every office knows, given a motive: it jams on purpose, " +
      "because it can read the deadline. Strong on recognition and surprise, " +
      "a notch below the winner on freshness — the jammed printer is familiar ground.",
  },
  {
    id: "ai-resignation",
    text: "I asked the AI to draft my resignation letter, and it scheduled a meeting first.",
    marks: [9, 8, 9, 9, 9],
    note:
      "The machine meant to replace office work has absorbed its worst habit: " +
      "it schedules a meeting before doing anything. Fresh and of the moment, " +
      "but the recognition is narrower — not every office lives with an AI yet.",
  },
  {
    id: "family-layoffs",
    text: "Our all-hands deck says 'we're a family' on the slide right above the one about the layoffs.",
    marks: [8, 10, 8, 9, 7],
    note:
      "Perfect recognition — everyone has sat under that slide — but the turn " +
      "is a juxtaposition rather than a landing, and the 'we're a family' " +
      "setup is a well-worn target, so freshness is the cost.",
  },
  {
    id: "toner-report",
    text: "The printer is out of toner, so naturally it printed a 40-page report to tell me so.",
    marks: [9, 8, 8, 8, 8],
    note:
      "A neat irony — the machine with nothing to print prints forty pages " +
      "about it — but 'naturally' does the winking for the reader, and the " +
      "turn is guessed halfway through the line.",
  },
  {
    id: "fire-drill",
    text: "The fire drill was the most productive meeting we've had all year: everyone left on time and nobody spoke.",
    marks: [9, 8, 8, 8, 8],
    note:
      "A likeable inversion — the only good meeting is the one that evacuates " +
      "the building — but the punchline is two clauses where one would do, " +
      "and 'productive meeting' setups are a crowded shelf.",
  },
];

// ---------------------------------------------------------------------------
// Picking the winner
// ---------------------------------------------------------------------------

type Scored = { joke: Joke; score: number };

/**
 * Rank the whole workshop, best first. Deterministic: the highest
 * weighted total wins, and on a tie the earlier joke in the list wins
 * (strict `>` only), so the choice never depends on run order, clock,
 * or environment.
 */
function rankWorkshop(jokes: Joke[]): Scored[] {
  const scored: Scored[] = jokes.map((joke) => ({ joke, score: total(joke.marks) }));
  scored.sort((a, b) => b.score - a.score);
  return scored;
}

// ---------------------------------------------------------------------------
// Gate validation: every check the sealed scorer applies, plus our own
// ---------------------------------------------------------------------------

/** Count characters the way the gate does: Unicode code points, not bytes. */
function countChars(text: string): number {
  return [...text].length;
}

/** Fail with a message that names the check and the offending value. */
function fail(check: string, detail: string): never {
  throw new Error(`gate check failed [${check}]: ${detail}`);
}

function checkLength(text: string): void {
  const chars = countChars(text);
  if (chars < GATE_MIN_CHARS) {
    fail("length", `entry is empty (${chars} characters, minimum ${GATE_MIN_CHARS})`);
  }
  if (chars > GATE_MAX_CHARS) {
    fail("length", `entry is ${chars} characters (maximum ${GATE_MAX_CHARS})`);
  }
}

function checkNotOnlyWhitespace(text: string): void {
  if (text.trim().length === 0) {
    fail("not-only-whitespace", "entry is empty or only whitespace");
  }
}

function checkSingleLine(text: string): void {
  // Plain newlines and carriage returns, plus the Unicode line and
  // paragraph separators that would also break a "single line" reading.
  if (/[\n\r\u2028\u2029]/.test(text)) {
    fail("single-line", "entry contains a line break");
  }
  if (text !== text.trim()) {
    fail("single-line", "entry has leading or trailing whitespace");
  }
}

function checkUtf8AndAscii(text: string): void {
  // The gate counts characters in UTF-8 text; confirm the text
  // round-trips cleanly through UTF-8 so no replacement characters
  // can slip in, and confirm it is plain printable ASCII so one
  // character is one byte is one code point — no counting surprises.
  if (Buffer.from(text, "utf8").toString("utf8") !== text) {
    fail("utf-8", "entry is not valid UTF-8 text");
  }
  if (!/^[\x20-\x7e]+$/.test(text)) {
    fail("ascii", "entry holds a character outside printable ASCII");
  }
}

function checkOfficeTopic(text: string): void {
  // Point 1 of the judge brief: it must be a joke ABOUT office life.
  // A line with no office vocabulary at all cannot be one.
  const officeWords = [
    "boss",
    "email",
    "meeting",
    "calendar",
    "office",
    "hr",
    "it",
    "printer",
    "reply",
    "thread",
    "cc",
    "attachment",
    "standup",
    "manager",
    "coworker",
    "desk",
    "inbox",
    "out-of-office",
    "performance review",
    "profile picture",
    "all-hands",
    "layoff",
    "resignation",
  ];
  const lower = text.toLowerCase();
  if (!officeWords.some((word) => lower.includes(word))) {
    fail("office-topic", "entry contains no office vocabulary");
  }
}

function checkNoCliche(text: string): void {
  // Point 5 of the judge brief: not the obvious Monday morning or
  // photocopier line. Reject the stock setups outright so a tired
  // candidate can never win the workshop by accident.
  const cliches = [
    "monday morning",
    "case of the mondays",
    "photocopier",
    "copy machine",
    "tgif",
    "coffee machine broke",
    "is it friday yet",
  ];
  const lower = text.toLowerCase();
  for (const cliche of cliches) {
    if (lower.includes(cliche)) {
      fail("freshness", `entry uses the stock line "${cliche}"`);
    }
  }
}

function checkTightness(text: string): void {
  // Point 4 of the judge brief: every word earning its place. A
  // content word (longer than three letters) repeated in one line is
  // a word that did not earn its second place.
  const words = text.split(/[^A-Za-z0-9']+/).filter((word) => word.length > 0);
  const seen = new Map<string, number>();
  for (const word of words) {
    if (word.length <= 3) continue;
    const lower = word.toLowerCase();
    const count = (seen.get(lower) ?? 0) + 1;
    seen.set(lower, count);
    if (count > 1) {
      fail("tightness", `content word "${lower}" repeats in one line`);
    }
  }
  // No double spaces: a gap is a word that is not there.
  if (text.includes("  ")) {
    fail("tightness", "entry contains a double space");
  }
}

/**
 * Run every gate check on a candidate. The sealed scorer applies the
 * length / whitespace / UTF-8 checks; the rest are this entry's own
 * reading of the judge brief, applied before anything is written so a
 * bad line can never reach the judge.
 */
function validateEntry(text: string): void {
  checkLength(text);
  checkNotOnlyWhitespace(text);
  checkSingleLine(text);
  checkUtf8AndAscii(text);
  checkOfficeTopic(text);
  checkNoCliche(text);
  checkTightness(text);
}

// ---------------------------------------------------------------------------
// Output: write exactly the joke, then prove the file holds it
// ---------------------------------------------------------------------------

function resolveOutputDir(): string {
  const fromEnv = process.env.MAKEFUN_OUTPUT_DIR;
  if (fromEnv !== undefined && fromEnv.trim() !== "") {
    return fromEnv;
  }
  return DEFAULT_OUTPUT_DIR;
}

function writeEntry(dir: string, text: string): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, ENTRY_FILENAME);
  // Exactly the joke, no trailing newline: a newline would be a 91st
  // character the gate would count and a second line it would reject.
  writeFileSync(path, text, "utf8");
  // The grader collects the output as another user than the one this
  // program runs as, so the file must be readable by everyone, and
  // the directory traversable by everyone.
  chmodSync(path, 0o644);
  chmodSync(dir, 0o755);
  return path;
}

function verifyWritten(path: string, expected: string): void {
  const actual = readFileSync(path, "utf8");
  if (actual !== expected) {
    fail("verify", `wrote ${actual.length} chars, expected ${expected.length}`);
  }
}

// ---------------------------------------------------------------------------
// Main: rank the workshop, gate the winner, write it
// ---------------------------------------------------------------------------

function main(): void {
  const ranked = rankWorkshop(WORKSHOP);
  const winner = ranked[0];

  if (ranked.length > 1 && ranked[0].score - ranked[1].score < MIN_WINNING_MARGIN) {
    throw new Error(
      `workshop undecided: winner leads by ${ranked[0].score - ranked[1].score} points ` +
        `(minimum margin ${MIN_WINNING_MARGIN})`,
    );
  }

  // The gate, plus our own stricter reading of the judge brief.
  validateEntry(winner.joke.text);

  // Write it, then read it back and prove it is byte-for-byte the joke.
  const outDir = resolveOutputDir();
  const path = writeEntry(outDir, winner.joke.text);
  verifyWritten(path, winner.joke.text);

  // A short, deterministic report on stdout (the judge reads the file,
  // not this log): which joke won, by how much, and how long it is.
  const ranking = ranked.map((entry) => `${entry.joke.id}=${entry.score}`).join(" ");
  console.log(`ranking: ${ranking}`);
  console.log(`winner: ${winner.joke.id} (${winner.score}/100)`);
  console.log(`chars: ${countChars(winner.joke.text)} (gate: ${GATE_MIN_CHARS}-${GATE_MAX_CHARS})`);
  console.log(`wrote: ${path}`);
  console.log(winner.joke.text);
}

main();
