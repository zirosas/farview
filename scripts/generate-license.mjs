import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const root = new URL('../', import.meta.url);
const files = ['COPYING', 'LICENSE', 'LICENSES/Google-Play-Services-exception.txt'];
const text = (await Promise.all(files.map((file) => readFile(new URL(file, root), 'utf8'))))
  .join('\n\n');
const output = `${JSON.stringify({ text }, null, 2)}\n`;
const target = new URL('assets/legal/farview-license.json', root);

if (process.argv.includes('--check')) {
  if (await readFile(target, 'utf8') !== output) {
    throw new Error('Bundled license is outdated. Run npm run licenses:generate.');
  }
  console.log('Bundled license matches COPYING, LICENSE and the linking exception.');
} else {
  await writeFile(target, output);
  console.log(`Updated ${fileURLToPath(target)}`);
}
