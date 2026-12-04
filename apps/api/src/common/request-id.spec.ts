import { type ArgumentMetadata, BadRequestException } from '@nestjs/common';
import {
  assertWellFormedId,
  isMalformedId,
  malformedId,
  RouteIdPipe,
} from './request-id';

/** Every code point in [from, to]. */
const range = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => from + i);

/** The controls an answer drops (H.2.g): Cc minus White_Space. */
const droppedControls = [
  ...range(0x00, 0x08),
  ...range(0x0e, 0x1f),
  ...range(0x7f, 0x84),
  ...range(0x86, 0x9f),
];
const hex = (code: number) => code.toString(16).toUpperCase().padStart(4, '0');

/** What a pipe call throws, or `undefined`. */
function thrown(run: () => unknown): unknown {
  try {
    run();
  } catch (err) {
    return err;
  }
  return undefined;
}

describe('isMalformedId (L.6.b)', () => {
  // U1
  it.each(droppedControls.map((code) => [hex(code), code]))(
    'refuses U+%s, alone and inside a real id',
    (_hex, code) => {
      const c = String.fromCharCode(code);
      expect(isMalformedId(c)).toBe(true);
      expect(isMalformedId(`ja:vocab:${c}心`)).toBe(true);
      expect(isMalformedId(`ja:vocab:心${c}`)).toBe(true);
    },
  );

  // U1
  it.each([
    ['a lone high surrogate', '\ud800'],
    ['a lone low surrogate', '\udc00'],
  ])('refuses %s, alone and inside a real id', (_name, s) => {
    expect(isMalformedId(s)).toBe(true);
    expect(isMalformedId(`ja:vocab:${s}心`)).toBe(true);
  });

  // U2
  it.each([
    ['tab', '\t'],
    ['LF', '\n'],
    ['VT', '\v'],
    ['FF', '\f'],
    ['CR', '\r'],
    ['NEL', '\u0085'],
    ['a space', ' '],
    ['a no-break space', ' '],
    ['an emoji', '😀'],
    ['the empty string', ''],
    ['a vocab id', 'ja:vocab:心'],
    ['a kana id', 'ja:kana:a'],
    ['a cuid', 'cmwjts1nx00049os92oiramzi'],
    ['a lesson slug', 'foundation-ja-ch12-l04'],
  ])('allows %s', (_name, s) => {
    expect(isMalformedId(s)).toBe(false);
    expect(isMalformedId(`ja:vocab:${s}心`)).toBe(false);
  });
});

describe('RouteIdPipe (L.6.b)', () => {
  const pipe = new RouteIdPipe();
  const meta = (
    type: ArgumentMetadata['type'],
    data?: string,
  ): ArgumentMetadata => ({ type, data });

  // U3
  it('refuses a malformed route param with a 400 naming the param, not the value', () => {
    const err = thrown(() =>
      pipe.transform('MARKER-U3\u0000', meta('param', 'itemId')),
    );

    expect(err).toBeInstanceOf(BadRequestException);
    const bad = err as BadRequestException;
    expect(bad.getStatus()).toBe(400);
    expect(bad.message).toBe(malformedId('itemId'));
    expect(JSON.stringify(bad.getResponse())).not.toContain('MARKER-U3');
  });

  // U3
  it.each(['ja:vocab:心', 'chk-1', 'tab\there', ''])(
    'returns a clean param %j as it is',
    (id) => {
      expect(pipe.transform(id, meta('param', 'id'))).toBe(id);
    },
  );

  // U3
  it.each(['body', 'query', 'custom'] as const)(
    'leaves a %s argument alone, NUL and all',
    (type) => {
      const text = 'いぬ\u0000';
      const body = { itemId: '\u0000', answer: 'いぬ\u0000' };

      expect(pipe.transform(text, meta(type, 'answer'))).toBe(text);
      expect(pipe.transform(body, meta(type))).toBe(body);
    },
  );

  // U3
  it('with a bare @Param(), refuses a malformed value under its own key', () => {
    const params = { attemptId: 'att-1', itemId: 'ja:kana:a\u0000' };

    const err = thrown(() => pipe.transform(params, meta('param')));

    expect(err).toBeInstanceOf(BadRequestException);
    expect((err as BadRequestException).message).toBe(malformedId('itemId'));
    const clean = { attemptId: 'att-1', itemId: 'ja:kana:a' };
    expect(pipe.transform(clean, meta('param'))).toBe(clean);
  });

  // U3
  it('checks each segment of a splat param', () => {
    const err = thrown(() =>
      pipe.transform(['a', 'b\u0001'], meta('param', 'path')),
    );

    expect((err as BadRequestException).message).toBe(malformedId('path'));
  });
});

describe('assertWellFormedId (L.6.b)', () => {
  // U4
  it('refuses a malformed body id with the same 400, naming the field', () => {
    const err = thrown(() =>
      assertWellFormedId('MARKER-U4\ud800', 'answers[3].itemId'),
    );

    expect(err).toBeInstanceOf(BadRequestException);
    const bad = err as BadRequestException;
    expect(bad.getStatus()).toBe(400);
    expect(bad.message).toBe(
      'Malformed id: answers[3].itemId contains a control character or an unpaired surrogate.',
    );
    expect(JSON.stringify(bad.getResponse())).not.toContain('MARKER-U4');
  });

  // U4
  it('returns nothing for a clean one', () => {
    expect(assertWellFormedId('ja:vocab:心', 'itemId')).toBeUndefined();
  });
});
