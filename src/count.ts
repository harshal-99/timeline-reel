// Anonymous counts for the public site, kept by GoatCounter. Off unless the build is given COUNTER_URL,
// so local copies and forks count nothing. It loads one tiny image and runs no outside code.
//
// What may be sent is this fixed list. Never add anything from a person's file: no places, dates,
// distances, titles or file names, and no error text, which could quote them.
declare const __COUNTER__: string;
export type Event = 'video-started' | 'video-finished' | 'video-failed' | 'images-failed';

export function countUrl(counter: string, event: Event | null, from: { path: string; referrer: string; width: number; bot: boolean }): string {
  const q = new URLSearchParams({ p: event ?? from.path, s: String(from.width), rnd: Math.random().toString(36).slice(2, 7) });
  if (event) { q.set('e', 'true'); q.set('ns', '1'); } // count every video, not once per visit
  else if (from.referrer) try { q.set('r', new URL(from.referrer).origin); } catch { /* not an address */ }
  if (from.bot) q.set('b', '153');
  return `${counter}?${q}`;
}

/** Counts a visit, or an event when given one. Never throws and never holds anything up. */
export function count(event: Event | null = null) {
  if (!__COUNTER__ || (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl) return;
  new Image().src = countUrl(__COUNTER__, event, { path: location.pathname, referrer: document.referrer, width: screen.width, bot: navigator.webdriver });
}
