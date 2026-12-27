// Runs after `vite build`: puts the landing page's HTML and search metadata into dist/index.html, so
// search engines and link previews see real content. Set SITE_URL to the public address when deploying.
import { readFileSync, writeFileSync } from 'node:fs';
import { renderToString } from 'react-dom/server';
import { EXPORT_STEPS, FAQ, SITE } from '../src/landing/content';
import { App } from '../src/ui/App';

const site = process.env.SITE_URL?.replace(/\/+$/, '');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// The privacy promise, enforced by the browser: this page may only talk to its own address and the
// satellite image server, plus the visit counter's one address if COUNTER_URL is set. Anything else, including a compromised dependency, is refused.
const policy = [
  "default-src 'none'", "script-src 'self' 'wasm-unsafe-eval'", "style-src 'self' 'unsafe-inline'", "font-src 'self' data:",
  `img-src 'self' blob: data:${process.env.COUNTER_URL ? ` ${process.env.COUNTER_URL}` : ''}`, "media-src 'self' blob:", "worker-src 'self' blob:", "manifest-src 'self'",
  "connect-src 'self' https://tiles.maps.eox.at", "form-action 'none'", "base-uri 'none'",
].join('; ');

const data = { '@context': 'https://schema.org', '@graph': [
  { '@type': 'WebApplication', name: SITE.name, description: SITE.description, applicationCategory: 'MultimediaApplication', operatingSystem: 'Any', browserRequirements: 'Requires JavaScript and WebGL 2', ...(site ? { url: `${site}/`, image: `${site}/og.jpg` } : {}) },
  { '@type': 'HowTo', name: 'Turn your Google Maps Timeline into a video', step: [
    { '@type': 'HowToStep', name: 'Export your timeline', text: `iPhone: ${EXPORT_STEPS.iphone.join(' ')} Android: ${EXPORT_STEPS.android.join(' ')}` },
    { '@type': 'HowToStep', name: 'Check your trips', text: 'Open Timeline.json in Timeline Reel, pick your dates, and fix any place, date or transport.' },
    { '@type': 'HowToStep', name: 'Download your video', text: 'Your browser makes the video and saves it as an MP4.' },
  ] },
  { '@type': 'FAQPage', mainEntity: FAQ.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
] };

const head = [
  `<meta http-equiv="Content-Security-Policy" content="${policy}" />`,
  `<meta name="description" content="${esc(SITE.description)}" />`,
  `<meta property="og:type" content="website" />`, `<meta property="og:site_name" content="${SITE.name}" />`,
  `<meta property="og:title" content="${esc(SITE.title)}" />`, `<meta property="og:description" content="${esc(SITE.description)}" />`,
  `<meta name="twitter:card" content="summary_large_image" />`,
  ...(site ? [`<link rel="canonical" href="${site}/" />`, `<meta property="og:url" content="${site}/" />`, `<meta property="og:image" content="${site}/og.jpg" />`,
    `<meta property="og:image:width" content="1200" />`, `<meta property="og:image:height" content="630" />`, `<meta property="og:image:alt" content="A satellite globe beside the words: Your year, on a globe" />`] : []),
  `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`,
].join('\n    ');

let html = readFileSync('dist/index.html', 'utf8');
html = html.replace(/<title>.*<\/title>/, `<title>${esc(SITE.title)}</title>`).replace('<meta name="theme-color"', () => `${head}\n    <meta name="theme-color"`).replace('<div id="root"></div>', () => `<div id="root">${renderToString(<App />)}</div>`);
writeFileSync('dist/index.html', html);
writeFileSync('dist/robots.txt', `User-agent: *\nAllow: /\n${site ? `\nSitemap: ${site}/sitemap.xml\n` : ''}`);
if (site) writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>${site}/</loc></url></urlset>\n`);
console.log(`Landing page written into dist/index.html${site ? ` for ${site}` : '. SITE_URL is not set, so there is no canonical link, sitemap or preview image yet.'}`);
