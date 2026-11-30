// Builds ../index.html from app.src.html + world.json.
// Usage: node tools/build-page.mjs
import fs from 'fs';
const here = (p) => new URL(p, import.meta.url);
const skel = fs.readFileSync(here('./skeleton.txt'), 'utf8');
const world = fs.readFileSync(here('./world.json'), 'utf8');
let src = fs.readFileSync(here('./app.src.html'), 'utf8');
src = src.replace('__WORLD_JSON__', () => world)
         .replace("'__SKELETON__'", () => JSON.stringify(skel).replace(/</g, '\\u003c'));
// A full HTML document so the page works on any static host (GitHub Pages).
const page = skel.replace('<html>', '<html lang="ko">') + src + '</body></html>\n';
fs.writeFileSync(here('../index.html'), page);
console.log('index.html', page.length, 'bytes');
