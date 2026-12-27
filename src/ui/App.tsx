import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { Landing } from '../landing/Landing';
import type { Opened } from './open';

const loadEditor = () => import('./Editor');
const Editor = lazy(() => loadEditor().then((m) => ({ default: m.Editor })));

export function App() {
  const [open, setOpen] = useState<Opened | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');

  const start = useCallback(async (read: () => Promise<unknown>, name: string) => {
    setBusy(true); setError('');
    try {
      const [{ openTimeline }] = await Promise.all([import('./open'), loadEditor()]);
      const x = await openTimeline(read, name);
      scrollTo(0, 0); setOpen(x);
      history.pushState({ editor: true }, ''); // so Back returns to the start page instead of leaving
    } catch (e) {
      const known = e instanceof Error && e.name === 'TimelineError';
      setError(known ? e.message : 'The file couldn’t be opened. Check your connection, reload the page and try again.');
      if (!known) console.error(e);
    } finally { setBusy(false); }
  }, []);
  useEffect(() => { const back = () => setOpen(null); addEventListener('popstate', back); return () => removeEventListener('popstate', back); }, []);

  const onFile = useCallback((f: File) => void start(async () => JSON.parse(await f.text()), f.name), [start]);
  const onSample = useCallback(() => void start(async () => (await import('../sample')).SAMPLE, 'Sample trips'), [start]);
  if (open) return <Suspense fallback={null}><Editor {...open} onClose={() => history.back()} /></Suspense>;
  return <Landing busy={busy} error={error} onFile={onFile} onSample={onSample} />;
}
