import { expect, test } from 'vitest';
import { countUrl } from '../src/count';

const from = { path: '/timeline-reel/', referrer: 'https://example.com/private/page?q=secret', width: 390, bot: false };
const sent = (e: Parameters<typeof countUrl>[1]) => { const p = new URL(countUrl('https://c.test/count', e, from)).searchParams; p.delete('rnd'); return Object.fromEntries(p); };

test('a visit sends the page, the screen width and only the site it came from', () => {
  expect(sent(null)).toEqual({ p: '/timeline-reel/', s: '390', r: 'https://example.com' });
});
test('an event sends its name and nothing about the reel', () => {
  expect(sent('video-finished')).toEqual({ p: 'video-finished', s: '390', e: 'true', ns: '1' });
});
