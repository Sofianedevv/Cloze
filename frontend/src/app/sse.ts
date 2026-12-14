import { AskEvent } from './api';

/**
 * Parses the complete SSE blocks of `text` from `offset` on. The text may end mid-event:
 * `next` is where the unparsed rest starts, to call again once more text has arrived.
 */
export function parseSse(text: string, offset: number): { events: AskEvent[]; next: number } {
  const events: AskEvent[] = [];
  let next = offset;
  for (let end = text.indexOf('\n\n', next); end !== -1; end = text.indexOf('\n\n', next)) {
    const block = text.slice(next, end);
    next = end + 2;
    let name = 'message';
    const data: string[] = [];
    for (const line of block.split('\n')) {
      const colon = line.indexOf(':');
      const field = colon === -1 ? line : line.slice(0, colon);
      const value = colon === -1 ? '' : line.slice(colon + 1).replace(/^ /, '');
      if (field === 'event') name = value;
      else if (field === 'data') data.push(value);
    }
    if (data.length) {
      events.push({ event: name, data: JSON.parse(data.join('\n')) } as AskEvent);
    }
  }
  return { events, next };
}
