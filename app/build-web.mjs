// Copy the game into app/www for the iOS app: the same files the website serves (the pages, src/, css/, assets/),
// unchanged. The app still uses the network like the website does (Supabase, the pinned CDN modules, Google Fonts).
// Usage (from app/): node build-web.mjs   (npm run sync also runs this, then copies www into the Xcode project)
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const WWW = new URL('www/', import.meta.url).pathname;
const DIRS = ['src', 'css', 'assets'];

rmSync(WWW, { recursive: true, force: true });
mkdirSync(WWW);
const pages = readdirSync(ROOT).filter((f) => f.endsWith('.html'));
for (const f of pages) cpSync(join(ROOT, f), join(WWW, f));
for (const d of DIRS) cpSync(join(ROOT, d), join(WWW, d), { recursive: true, filter: (p) => !p.endsWith('.DS_Store') });
console.log(`www: ${pages.length} pages + ${DIRS.join(', ')}`);
