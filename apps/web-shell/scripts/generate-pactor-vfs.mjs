import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const shellRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pactorDir = path.join(shellRoot, '.generated', 'pactor');

function walk(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return walk(full);
    if (entry.name.endsWith('.json') || entry.name.endsWith('.yaml') || entry.name.endsWith('.yml')) {
      return [full];
    }
    return [];
  });
}

const files = {};
for (const file of walk(pactorDir).sort()) {
  const rel = path.relative(pactorDir, file).split(path.sep).join('/');
  files[rel] = fs.readFileSync(file, 'utf8');
}

const outDir = path.join(shellRoot, 'src', 'cloudflare');
fs.mkdirSync(outDir, { recursive: true });
const outPath = path.join(outDir, 'pactor-virtual-fs-data.ts');
const body = `export const PACTOR_VIRTUAL_FILES: Record<string, string> = ${JSON.stringify(files, null, 2)};\n`;
fs.writeFileSync(outPath, body, 'utf8');
console.log(`[generate-pactor-vfs] wrote ${Object.keys(files).length} files -> ${path.relative(shellRoot, outPath)}`);
