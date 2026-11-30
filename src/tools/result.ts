import { toolErrorText } from '../errors.js';

/** A successful tool result rendering `data` as pretty JSON text. */
export function ok(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] };
}

/** An error tool result with a translated, user-facing message. */
export function fail(err: unknown) {
  return { isError: true, content: [{ type: 'text' as const, text: toolErrorText(err) }] };
}

/** A refusal tool result carrying a fixed message (e.g. missing confirmation). */
export function refuse(text: string) {
  return { isError: true, content: [{ type: 'text' as const, text }] };
}
