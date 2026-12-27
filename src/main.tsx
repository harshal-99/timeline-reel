import { createRoot, hydrateRoot } from 'react-dom/client';
import './index.css';
import { count } from './count';
import { App } from './ui/App';

// The built page arrives with the landing page already in it (scripts/prerender.tsx).
const root = document.getElementById('root')!;
if (root.firstElementChild) hydrateRoot(root, <App />); else createRoot(root).render(<App />);
count();
