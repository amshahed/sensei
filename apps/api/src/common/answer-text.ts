import { BadRequestException } from '@nestjs/common';

/**
 * The longest answer Sensei grades, in Unicode code points (H.2.f, H.2.g). It
 * is 12 times the longest answer the course expects, and well clear of the
 * rōmaji run that overflows wanakana's stack (about 3,750 at the default
 * stack, 1,800 at half of it).
 */
export const ANSWER_MAX_CHARS = 1000;

/**
 * The refusal for a single answer over the limit (P1), naming the limit from
 * {@link ANSWER_MAX_CHARS} so the two can't disagree. Never echoes the answer.
 */
export const ANSWER_TOO_LONG = `This answer is too long: an answer can be at most ${ANSWER_MAX_CHARS.toLocaleString('en-US')} characters.`;

/**
 * Control characters that aren't whitespace: Unicode Cc minus White_Space, so
 * U+0000–0008, U+000E–001F, U+007F–0084 and U+0086–009F. Tab, LF, VT, FF, CR
 * and NEL are kept. No keyboard types the rest, NUL crashes the tokenizer, and
 * Postgres refuses it in text and jsonb.
 */
const DROPPED_CONTROLS = /(?![\t\n\v\f\r\u0085])\p{Cc}/gu;

/**
 * Half of a surrogate pair with no other half. With the `u` flag a pair is one
 * code point above U+FFFF, so only a lone half matches. A lone high one
 * crashes the tokenizer, and Postgres refuses either.
 */
const LONE_SURROGATE = /[\uD800-\uDFFF]/gu;

/**
 * An answer's text as every surface grades and stores it (H.2.g, 1.1): the
 * control characters above dropped, then every lone surrogate, then trimmed.
 * Controls go first, so a pair split by one rejoins. The result is always
 * well-formed UTF-16. Zero-width and other formatting characters are left
 * alone: they crash nothing, and matching them is a separate question.
 */
export function answerText(raw: string): string {
  return raw.replace(DROPPED_CONTROLS, '').replace(LONE_SURROGATE, '').trim();
}

/** Non-global copies of the two patterns, so `.test` keeps no `lastIndex`. */
const HAS_DROPPED_CONTROL = new RegExp(DROPPED_CONTROLS.source, 'u');
const HAS_LONE_SURROGATE = new RegExp(LONE_SURROGATE.source, 'u');

/**
 * Whether `text` holds a character {@link answerText} drops: a control
 * character that isn't whitespace, or half of a surrogate pair on its own. An
 * id with one is malformed (L.6.b): no real id has one, and NUL or a lone
 * surrogate makes a database lookup fail.
 */
export function hasDroppedCharacter(text: string): boolean {
  return HAS_DROPPED_CONTROL.test(text) || HAS_LONE_SURROGATE.test(text);
}

/**
 * The UTF-16 length of `text`'s first {@link ANSWER_MAX_CHARS} code points,
 * or `text.length` when it has no more than that. A code point is one or two
 * UTF-16 units, so a string no longer than the limit in units is within it.
 */
function withinLimitEnd(text: string): number {
  if (text.length <= ANSWER_MAX_CHARS) return text.length;
  let end = 0;
  let count = 0;
  for (const c of text) {
    if (count === ANSWER_MAX_CHARS) break;
    end += c.length;
    count++;
  }
  return end;
}

/**
 * Whether `text` is longer than {@link ANSWER_MAX_CHARS} code points. An emoji
 * that is one code point counts as one, though it is two UTF-16 units.
 */
export function exceedsAnswerLimit(text: string): boolean {
  return withinLimitEnd(text) < text.length;
}

/**
 * A chapter-test answer (H.2.f 3.3): its text, cut to its first
 * {@link ANSWER_MAX_CHARS} code points if it is longer. `tooLong` says it was
 * cut: the caller scores it wrong, like a blank answer, without grading it.
 */
export function testAnswer(raw: string): { text: string; tooLong: boolean } {
  const text = answerText(raw);
  const end = withinLimitEnd(text);
  return end < text.length
    ? { text: text.slice(0, end), tooLong: true }
    : { text, tooLong: false };
}

/**
 * A lesson check, review or practice answer (H.2.f 3.2): its text, or a 400
 * if it is over the limit, before anything reads, grades or counts it.
 */
export function singleAnswer(raw: string): string {
  const text = answerText(raw);
  if (exceedsAnswerLimit(text)) {
    throw new BadRequestException(ANSWER_TOO_LONG);
  }
  return text;
}
