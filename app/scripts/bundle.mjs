// npm run bundle: one self-contained HTML file in dist/, for opening on a phone or passing to someone.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const app = fileURLToPath(new URL('..', import.meta.url)), read = (f) => readFileSync(app + f, 'utf8');
const hash = (s) => `'sha256-${createHash('sha256').update(s, 'utf8').digest('base64')}'`;
const scripts = [];
let html = read('index.html');
const css = `\n${read('css/app.css')}`;
html = html.replace('<link rel="stylesheet" href="css/app.css">', () => `<style>${css}</style>`);
html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, f) => {
  const js = `\n${read(f)}`.replace(/\r\n?/g, '\n');
  if (/<\/script|<!--/i.test(js)) throw new Error(`${f} would end its own script tag`);
  scripts.push(hash(js));
  return `<script>${js}</script>`;
});
// Only these exact scripts may run, and nothing may connect out.
html = html.replace(/content="default-src[^"]+"/, () => `content="default-src 'none'; script-src ${scripts.join(' ')}; style-src ${hash(css)}; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'"`);
mkdirSync(`${app}dist`, { recursive: true });
writeFileSync(`${app}dist/cv-workbench.html`, html);
console.log(`dist/cv-workbench.html  ${Math.round(html.length / 1024)} KB`);
