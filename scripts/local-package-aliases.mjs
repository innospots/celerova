import { createRequire } from 'node:module';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

const REACT_ECOSYSTEM_DEPS = [
  'lucide-react',
  '@base-ui/react',
  'use-sync-external-store',
  'cmdk',
  'vaul',
  'react-day-picker',
  'react-resizable-panels',
  'embla-carousel-react',
  'input-otp',
  'react-grid-layout',
  'react-syntax-highlighter',
];

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pickTarget(value) {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return null;
  return pickTarget(value.import) ?? pickTarget(value.default) ?? pickTarget(value.require) ?? null;
}

function isPackageDir(dir) {
  const parent = basename(dirname(dir));
  return parent === 'node_modules' || (parent.startsWith('@') && basename(dirname(dirname(dir))) === 'node_modules');
}

function findPackageRootFrom(entryFile, expectedName) {
  let dir = dirname(entryFile);
  while (true) {
    const manifest = join(dir, 'package.json');
    if (existsSync(manifest) && isPackageDir(dir)) {
      try {
        const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
        if (pkg.name === expectedName) return dir;
      } catch {
        // ignore malformed package.json while walking up
      }
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function collectExportsAliases(name, pkgDir, pkg) {
  const pairs = [];
  const seen = new Set();
  const push = (specifier, relTarget) => {
    if (!relTarget || seen.has(specifier)) return;
    const file = resolve(pkgDir, relTarget);
    if (!existsSync(file)) return;
    seen.add(specifier);
    pairs.push({ specifier, file });
  };

  if (pkg.exports && typeof pkg.exports === 'object' && !Array.isArray(pkg.exports)) {
    for (const [key, value] of Object.entries(pkg.exports)) {
      if (key.includes('*')) continue;
      if (key.startsWith('./')) {
        push(`${name}${key.slice(1)}`, pickTarget(value));
      } else if (key === '.') {
        push(name, pickTarget(value));
      }
    }
  } else {
    const mainTarget = pkg.module ?? pkg.main;
    if (mainTarget) push(name, mainTarget);
  }

  for (const css of ['./styles.css', './tokens.css']) {
    if (!seen.has(`${name}${css.slice(1)}`) && existsSync(join(pkgDir, css))) {
      push(`${name}${css.slice(1)}`, css);
    }
  }
  return pairs;
}

export function buildLocalPackageAliasPairs({ celerovaRoot, pactorRoot, proRoot }) {
  const resolvedPactorRoot = resolve(celerovaRoot, pactorRoot ?? '../pactor');
  const resolvedProRoot = resolve(celerovaRoot, proRoot ?? '../pactor-pro');
  const packageDirs = [];

  if (process.env.PACTOR_LOCAL_SOURCE === '1') {
    const pactorPackagesDir = join(resolvedPactorRoot, 'packages');
    if (existsSync(pactorPackagesDir)) {
      for (const entry of readdirSync(pactorPackagesDir)) {
        const dir = join(pactorPackagesDir, entry);
        if (existsSync(join(dir, 'package.json'))) packageDirs.push(dir);
      }
    }
    for (const name of ['components', 'blocks', 'i18n', 'license']) {
      const dir = join(resolvedProRoot, 'packages', name);
      if (existsSync(join(dir, 'package.json'))) packageDirs.push(dir);
    }
  }

  const builtPackageDirs = packageDirs.filter(dir => existsSync(join(dir, 'dist')));
  const allPairs = new Map();
  const depContexts = [createRequire(join(celerovaRoot, 'package.json'))];
  if (packageDirs.length === 0) {
    for (const anchor of ['@pactor-app/ui', '@pactor-pro/components', '@pactor-app/chat']) {
      try {
        const rootRequire = createRequire(join(celerovaRoot, 'package.json'));
        const entryFile = rootRequire.resolve(anchor);
        const pkgDir = findPackageRootFrom(entryFile, anchor);
        if (pkgDir) depContexts.push(createRequire(join(pkgDir, 'package.json')));
      } catch {
        // fall back to root resolution context when package is not installed yet
      }
    }
  }

  for (const dir of builtPackageDirs) {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    if (!pkg.name) continue;
    for (const pair of collectExportsAliases(pkg.name, dir, pkg)) {
      if (!allPairs.has(pair.specifier)) allPairs.set(pair.specifier, pair.file);
    }
    const entry = (pkg.exports && typeof pkg.exports === 'object' ? pickTarget(pkg.exports['.']) : null) ?? pkg.module ?? pkg.main;
    if (entry && existsSync(join(dir, entry))) {
      depContexts.push(createRequire(join(dir, entry)));
    }
  }

  for (const depName of REACT_ECOSYSTEM_DEPS) {
    for (const req of depContexts) {
      try {
        const entryFile = req.resolve(depName);
        const pkgDir = findPackageRootFrom(entryFile, depName);
        if (!pkgDir) continue;
        const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
        for (const pair of collectExportsAliases(depName, pkgDir, pkg)) {
          if (!allPairs.has(pair.specifier)) allPairs.set(pair.specifier, pair.file);
        }
        break;
      } catch {
        // try next resolution context
      }
    }
  }

  return [...allPairs.entries()].map(([specifier, file]) => ({ specifier, file }));
}

export function buildLocalPackageAliases(options) {
  const pairs = buildLocalPackageAliasPairs(options);
  const viteAliases = pairs.map(({ specifier, file }) => ({
    find: new RegExp(`^${escapeRegExp(specifier)}$`),
    replacement: file,
  }));
  const inlineMatchers = [
    ...REACT_ECOSYSTEM_DEPS,
    '@pactor-app',
    '@pactor-pro',
    /\/pactor\/packages\//,
    /\/pactor-pro\/packages\//,
  ];
  return { viteAliases, inlineMatchers };
}
