import { BadRequestException } from '@nestjs/common';
import { mulberry32 } from '../testing/random';
import {
  ANSWER_MAX_CHARS,
  ANSWER_TOO_LONG,
  answerText,
  exceedsAnswerLimit,
  hasDroppedCharacter,
  singleAnswer,
  testAnswer,
} from './answer-text';

/** ES2024's `isWellFormed`: Node 22 has it, the ES2023 lib doesn't type it. */
const wellFormed = (s: string) =>
  (s as string & { isWellFormed(): boolean }).isWellFormed();

const codePoints = (s: string) => [...s].length;

/** The control characters an answer drops (H.2.g 1.1): Cc minus White_Space. */
const isDroppedControl = (unit: number) =>
  unit <= 0x08 ||
  (unit >= 0x0e && unit <= 0x1f) ||
  (unit >= 0x7f && unit <= 0x9f && unit !== 0x85);
const isHigh = (unit: number) => unit >= 0xd800 && unit <= 0xdbff;
const isLow = (unit: number) => unit >= 0xdc00 && unit <= 0xdfff;

/**
 * The rule written out unit by unit, to check the regexes against: drop the
 * controls, then every surrogate that isn't half of an adjacent pair, then trim.
 */
function reference(raw: string): string {
  const units = raw.split('').filter((u) => !isDroppedControl(u.charCodeAt(0)));
  const kept: string[] = [];
  for (let i = 0; i < units.length; i++) {
    const unit = units[i].charCodeAt(0);
    const next = units[i + 1]?.charCodeAt(0) ?? 0;
    if (isHigh(unit) && isLow(next)) {
      kept.push(units[i], units[i + 1]);
      i++;
    } else if (!isHigh(unit) && !isLow(unit)) {
      kept.push(units[i]);
    }
  }
  return kept.join('').trim();
}

describe('answerText (H.2.f, H.2.g)', () => {
  // U1
  it.each([
    0x0000, 0x0001, 0x0008, 0x000e, 0x001f, 0x007f, 0x0080, 0x0084, 0x0086,
    0x009f,
  ])('drops the control character U+%s', (code) => {
    const c = String.fromCharCode(code);
    expect(answerText(`ね${c}こ`)).toBe('ねこ');
    expect(answerText(`${c}dog${c}`)).toBe('dog');
  });

  // U1
  it.each([
    ['tab', '\t'],
    ['LF', '\n'],
    ['VT', '\v'],
    ['FF', '\f'],
    ['CR', '\r'],
    ['NEL', '\u0085'],
  ])('keeps %s, a whitespace control', (_name, c) => {
    expect(answerText(`ね${c}こ`)).toBe(`ね${c}こ`);
  });

  // U2
  it.each([
    ['a lone high', '\ud800'],
    ['a lone low', '\udc00'],
  ])('drops %s surrogate at the start, middle and end', (_name, s) => {
    expect(answerText(`${s}inu`)).toBe('inu');
    expect(answerText(`i${s}nu`)).toBe('inu');
    expect(answerText(`inu${s}`)).toBe('inu');
  });

  // U2
  it('keeps a valid pair, and a pair split by a control rejoins', () => {
    expect(answerText('😀')).toBe('😀');
    expect(answerText('a😀b')).toBe('a😀b');
    expect(answerText('\ud83d\u0000\ude00')).toBe('😀');
    // A lone half next to a pair: only the lone one goes.
    expect(answerText('\ud83d😀')).toBe('😀');
    expect(answerText('😀\ude00')).toBe('😀');
  });

  // U3
  it('on 2,000 random strings: well-formed, no dropped code point, and exactly the rule', () => {
    const random = mulberry32(20261203);
    const pick = (from: number, to: number) =>
      from + Math.floor(random() * (to - from + 1));
    const droppedControls = [
      ...Array.from({ length: 9 }, (_, i) => i),
      ...Array.from({ length: 18 }, (_, i) => 0x0e + i),
      ...Array.from({ length: 6 }, (_, i) => 0x7f + i),
      ...Array.from({ length: 26 }, (_, i) => 0x86 + i),
    ];
    const unit = (): number => {
      const r = random();
      if (r < 0.25) return droppedControls[pick(0, droppedControls.length - 1)];
      if (r < 0.35) return [0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x85][pick(0, 5)];
      if (r < 0.55) return pick(0xd800, 0xdbff);
      if (r < 0.75) return pick(0xdc00, 0xdfff);
      if (r < 0.85) return pick(0x20, 0x7e);
      if (r < 0.95) return pick(0x3041, 0x30ff);
      return pick(0, 0xffff);
    };
    for (let n = 0; n < 2000; n++) {
      const raw = String.fromCharCode(
        ...Array.from({ length: pick(0, 40) }, unit),
      );
      const out = answerText(raw);
      expect(wellFormed(out)).toBe(true);
      expect(out.split('').some((u) => isDroppedControl(u.charCodeAt(0)))).toBe(
        false,
      );
      expect(out).toBe(reference(raw));
    }
  });

  // U8
  it.each([
    ['a zero-width space', 'ね​こ'],
    ['a zero-width no-break space', 'ね﻿こ'],
    ['a noncharacter', 'ね￿こ'],
    ['Japanese quote brackets', '「ねこ」'],
    ['é, precomposed', 'café'],
    ['é, with a combining mark', 'café'],
  ])('leaves %s alone', (_name, s) => {
    expect(answerText(s)).toBe(s);
  });

  // U9
  it('an answer of only control characters is blank', () => {
    expect(answerText('\u0000\u0001')).toBe('');
    expect(answerText(' \u0000 \u007f ')).toBe('');
  });
});

describe('hasDroppedCharacter (L.6.b)', () => {
  // A1
  it('is true exactly when answerText would drop something, on every UTF-16 unit', () => {
    const disagree: string[] = [];
    for (let unit = 0; unit <= 0xffff; unit++) {
      const s = `x${String.fromCharCode(unit)}x`;
      if (hasDroppedCharacter(s) !== (answerText(s) !== s)) {
        disagree.push(unit.toString(16));
      }
    }
    expect(disagree).toEqual([]);
  });

  // A1
  it.each([
    ['an emoji', '😀'],
    ['U+10000', '\u{10000}'],
    ['U+10FFFF', '\u{10FFFF}'],
  ])('is false for %s, a valid pair', (_name, pair) => {
    expect(hasDroppedCharacter(`x${pair}x`)).toBe(false);
  });

  // A2
  it('keeps no state between calls', () => {
    for (const s of ['a\u0000b', 'a\ud800b']) {
      expect(hasDroppedCharacter(s)).toBe(true);
      expect(hasDroppedCharacter(s)).toBe(true);
    }
  });
});

describe('the 1,000-character limit (H.2.f)', () => {
  const a = (n: number) => 'a'.repeat(n);
  const emoji = (n: number) => '😀'.repeat(n);

  it('is 1,000 code points, and the refusal says so word for word (H.2.g 1.4)', () => {
    expect(ANSWER_MAX_CHARS).toBe(1000);
    expect(ANSWER_TOO_LONG).toBe(
      'This answer is too long: an answer can be at most 1,000 characters.',
    );
  });

  // U5
  it.each([
    ["'a'×1000", a(1000), a(1000)],
    ["'😀'×1000 (2,000 UTF-16 units)", emoji(1000), emoji(1000)],
    ['1,000 with spaces at either end', `  ${a(1000)}\n`, a(1000)],
    ['1,000 and 50 NULs', a(1000) + '\u0000'.repeat(50), a(1000)],
    [
      '5,000 lone surrogates and 10 letters',
      '\ud800'.repeat(5000) + a(10),
      a(10),
    ],
  ])('accepts %s', (_name, raw, text) => {
    expect(singleAnswer(raw)).toBe(text);
    expect(exceedsAnswerLimit(answerText(raw))).toBe(false);
  });

  // U5
  it.each([
    ["'a'×1001", a(1001)],
    ["'😀'×1001", emoji(1001)],
    ['1,001 with a NUL in the middle', a(500) + '\u0000' + a(501)],
  ])('refuses %s', (_name, raw) => {
    expect(() => singleAnswer(raw)).toThrow(BadRequestException);
    expect(exceedsAnswerLimit(answerText(raw))).toBe(true);
  });

  // U6
  it('refuses with a 400 that names the limit and never repeats the answer', () => {
    const marker = 'MARKER-7f3a';
    let caught: unknown;
    try {
      singleAnswer(marker + a(1000));
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(BadRequestException);
    const err = caught as BadRequestException;
    expect(err.getStatus()).toBe(400);
    expect(err.message).toBe(ANSWER_TOO_LONG);
    expect(err.message).toContain('1,000');
    expect(JSON.stringify(err.getResponse())).not.toContain(marker);
  });

  // U4
  it('cuts by code points, never between the halves of a pair', () => {
    const cut = testAnswer(emoji(1001));
    expect(cut.tooLong).toBe(true);
    expect(codePoints(cut.text)).toBe(1000);
    expect(cut.text).toHaveLength(2000);
    expect(wellFormed(cut.text)).toBe(true);

    // 1,000 UTF-16 units in would split a pair here.
    const odd = testAnswer('a' + emoji(1000));
    expect(odd.tooLong).toBe(true);
    expect(odd.text).toBe('a' + emoji(999));
    expect(wellFormed(odd.text)).toBe(true);
  });

  // U7
  it('a chapter-test answer over the limit is cut to its first 1,000', () => {
    expect(testAnswer('x'.repeat(6000))).toEqual({
      text: 'x'.repeat(1000),
      tooLong: true,
    });
    expect(testAnswer('x'.repeat(1000))).toEqual({
      text: 'x'.repeat(1000),
      tooLong: false,
    });
  });

  it('a chapter-test answer is cleaned and trimmed like any other', () => {
    expect(testAnswer('  dog\u0000 ')).toEqual({ text: 'dog', tooLong: false });
    expect(testAnswer('')).toEqual({ text: '', tooLong: false });
  });
});
