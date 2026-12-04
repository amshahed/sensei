import {
  type ArgumentMetadata,
  BadRequestException,
  Injectable,
  type PipeTransform,
} from '@nestjs/common';
import { hasDroppedCharacter } from './answer-text';

/**
 * The refusal for a malformed id (L.6.b), naming the route param or body
 * field it came in. Never echoes the id, as ANSWER_TOO_LONG never echoes the
 * answer.
 */
export const malformedId = (field: string): string =>
  `Malformed id: ${field} contains a control character or an unpaired surrogate.`;

/**
 * An id is malformed when it holds a character an answer drops (H.2.g): a
 * control character that isn't whitespace, or a lone surrogate. No real id
 * has one, and NUL or a lone surrogate makes a database lookup fail (a 500).
 * Tab, LF, VT, FF, CR and NEL are allowed: an id with one is just unknown.
 */
export const isMalformedId = hasDroppedCharacter;

/** A 400 if `value`, an id from a request body, is malformed (L.6.b). */
export function assertWellFormedId(value: string, field: string): void {
  if (isMalformedId(value)) throw new BadRequestException(malformedId(field));
}

/** A param's string values: Express gives a string, or an array for a splat. */
const strings = (value: unknown): string[] =>
  typeof value === 'string'
    ? [value]
    : Array.isArray(value)
      ? value.filter((v): v is string => typeof v === 'string')
      : [];

/**
 * Refuses a malformed id in the URL path with a 400, before the handler runs
 * (L.6.b). Registered for every route in AppModule, so a new route can't
 * forget it. It looks only at route params: bodies, queries and custom
 * decorators pass through untouched, so answers keep H.2.f's rule. A URL path
 * has no use for these characters, so the rule holds for any future param.
 * Values are returned exactly as given.
 */
@Injectable()
export class RouteIdPipe implements PipeTransform {
  transform(value: unknown, { type, data }: ArgumentMetadata): unknown {
    if (type !== 'param') return value;
    // `@Param('id')` gives the value; a bare `@Param()` gives every param.
    const named: [string, unknown][] =
      data !== undefined
        ? [[data, value]]
        : value !== null && typeof value === 'object'
          ? Object.entries(value)
          : [];
    for (const [field, raw] of named) {
      for (const id of strings(raw)) assertWellFormedId(id, field);
    }
    return value;
  }
}
