import { parseSse } from './sse';

describe('parseSse', () => {
  it('parses complete events and stops before a partial one', () => {
    const text = 'event:status\ndata:{"stage":"retrieving"}\n\nevent:token\ndata:{"text":"Le pr';
    const { events, next } = parseSse(text, 0);

    expect(events).toEqual([{ event: 'status', data: { stage: 'retrieving' } }]);
    expect(text.slice(next)).toBe('event:token\ndata:{"text":"Le pr');
  });

  it('resumes from the offset once the rest has arrived', () => {
    const first = 'event:token\ndata:{"text":"Le "}\n\n';
    const full = first + 'event:token\ndata: {"text":"préavis"}\n\nevent:done\ndata:{"status":"ANSWERED"}\n\n';

    const { next } = parseSse(first, 0);
    const { events } = parseSse(full, next);

    expect(events).toEqual([
      { event: 'token', data: { text: 'préavis' } },
      { event: 'done', data: { status: 'ANSWERED' } },
    ]);
  });

  it('joins multi-line data', () => {
    const { events } = parseSse('event:citations\ndata:[1,\ndata:2]\n\n', 0);
    expect(events).toEqual([{ event: 'citations', data: [1, 2] }]);
  });
});
