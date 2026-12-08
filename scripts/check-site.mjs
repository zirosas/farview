import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const out = path.join(root, 'dist/site');
const errors = [];
for (const name of ['index.html', 'privacy.html', 'support.html', 'delete-account.html', 'delete-data.html']) {
  const html = fs.readFileSync(path.join(out, name), 'utf8');
  if (/support@farview\.app|example\.com|TODO|PLACEHOLDER/.test(html)) errors.push(`${name}: placeholder content`);
  for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const url = match[1];
    if (/^(https?:|mailto:|data:)/.test(url)) continue;
    const [file, fragment] = url.split('#');
    let target = path.resolve(out, file || name);
    if (fs.existsSync(target) && fs.statSync(target).isDirectory()) target = path.join(target, 'index.html');
    if (!fs.existsSync(target)) { errors.push(`${name}: broken link ${url}`); continue; }
    if (fragment && !fs.readFileSync(target, 'utf8').includes(`id="${fragment}"`)) errors.push(`${name}: missing anchor ${url}`);
  }
}
const css = fs.readFileSync(path.join(out, 'styles.css'), 'utf8');
for (const match of css.matchAll(/url\(['"]?([^'"\)]+)['"]?\)/g)) {
  if (!fs.existsSync(path.resolve(out, match[1]))) errors.push(`Missing stylesheet asset ${match[1]}`);
}
for (const [file, width, height] of [
  ['docs/store/icon-512.png', 512, 512], ['docs/store/feature-graphic.png', 1024, 500],
  ['site/assets/social-card.png', 1200, 630], ['assets/icon.png', 1024, 1024],
]) {
  const data = fs.readFileSync(path.join(root, file));
  if (data.readUInt32BE(16) !== width || data.readUInt32BE(20) !== height) errors.push(`${file}: wrong dimensions`);
}
for (const font of ['inter', 'manrope']) {
  if (fs.readFileSync(path.join(out, `assets/${font}-latin.woff2`)).toString('ascii', 0, 4) !== 'wOF2') errors.push(`${font}: invalid font`);
}
if (errors.length) throw new Error(errors.join('\n'));
console.log('site:check: links, anchors, fonts, contact details and image dimensions passed.');
