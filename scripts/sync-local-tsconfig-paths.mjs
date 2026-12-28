import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { buildLocalPackageAliasPairs } from './local-package-aliases.mjs';

const rootDir = resolve(import.meta.dirname, '..');
const pactorRoot = process.env.PACTOR_ROOT ?? '../pactor';
const proRoot = process.env.PACTOR_PRO_ROOT ?? '../pactor-pro';
const pairs = buildLocalPackageAliasPairs({ celerovaRoot: rootDir, pactorRoot, proRoot });

for (const tsconfigPath of [join(rootDir, 'tsconfig.json'), join(rootDir, 'apps/web-shell/tsconfig.json')]) {
  const tsconfig = JSON.parse(readFileSync(tsconfigPath, 'utf8'));
  const tsconfigDir = resolve(tsconfigPath, '..');
  const preserved = Object.fromEntries(
    Object.entries(tsconfig.compilerOptions.paths ?? {}).filter(([key]) => !pairs.some(p => p.specifier === key)),
  );
  const localPaths = {};
  for (const { specifier, file } of pairs) {
    const target = file.endsWith('.js') && existsSync(`${file.slice(0, -3)}.d.ts`) ? file.slice(0, -3) : file;
    const rel = relative(tsconfigDir, target);
    localPaths[specifier] = [rel.startsWith('.') ? rel : `./${rel}`];
  }
  tsconfig.compilerOptions.paths = { ...preserved, ...localPaths };
  writeFileSync(tsconfigPath, JSON.stringify(tsconfig, null, 2) + '\n');
  console.log(`updated paths in ${tsconfigPath} (${Object.keys(localPaths).length} local specifiers)`);
}
