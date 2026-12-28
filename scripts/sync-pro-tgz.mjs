import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const proRoot = path.resolve(root, process.env.PACTOR_PRO_ROOT ?? '../pactor-pro');
const vendorDir = path.join(root, 'vendor-pro');
fs.mkdirSync(vendorDir, { recursive: true });

const names = ['license', 'i18n', 'components', 'blocks'];
for (const name of names) {
  const pkgDir = path.join(proRoot, 'packages', name);
  const version = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8')).version;
  execFileSync('pnpm', ['pack', '--pack-destination', vendorDir], { cwd: pkgDir, stdio: 'inherit' });
  console.log(`packed @pactor-pro/${name}@${version} -> vendor-pro`);
}
