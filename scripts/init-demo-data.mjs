#!/usr/bin/env node
/**
 * 首次安装依赖时离线初始化演示数据（JSON 文件存储，无需预先启动 Next 服务）：
 * - 空数据/无任务时：用 Vite SSR 加载 apps/web-shell 的 route.ts 处理器，在进程内临时起一个随机端口的本地 HTTP 服务，
 *   在同一进程内调用 seed-demo-data.mjs 的 runSeed，复用同一个 JsonDatabase 实例完成全套造数。
 * - 非空数据（已有未归档任务）默认跳过，绝不重复造数或覆盖已有数据；--force 可手动强制追加造数。
 * - --postinstall 模式下：遇 CI 或 SKIP_DEMO_SEED=1 自动跳过（FORCE_DEMO_SEED=1 可强制），任何异常仅告警并以退出码 0 结束，不阻断依赖安装。
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { buildLocalPackageAliases } from './local-package-aliases.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = new Set(process.argv.slice(2));
const isPostinstall = args.has('--postinstall') || process.env.npm_lifecycle_event === 'postinstall';
const force = args.has('--force') || process.env.FORCE_DEMO_SEED === '1';
const isCi = Boolean(process.env.CI && process.env.CI !== 'false' && process.env.CI !== '0');

function log(...msg) {
  console.log('[demo-init]', ...msg);
}

function resolveDbFile() {
  const envPath = process.env.TASK_DB_PATH;
  if (envPath && envPath !== ':memory:') return path.resolve(envPath);
  return path.join(ROOT, '.data', 'tasks.sqlite');
}

function resolveJsonDir(dbFile) {
  if (process.env.TASK_JSON_DIR && process.env.TASK_JSON_DIR.trim()) {
    return path.resolve(process.env.TASK_JSON_DIR.trim());
  }
  return path.resolve(dbFile).replace(/\.(sqlite3?|db)$/i, '') + '-json';
}

function countActiveTasks(jsonDir) {
  const taskFile = path.join(jsonDir, 'task.json');
  if (!fs.existsSync(taskFile)) return 0;
  const rows = JSON.parse(fs.readFileSync(taskFile, 'utf8'));
  if (!Array.isArray(rows)) return 0;
  return rows.filter((r) => r && r.archived_at == null).length;
}

function resolveViteCreateServer() {
  const pnpmDir = path.join(ROOT, 'node_modules', '.pnpm');
  const entry = fs.readdirSync(pnpmDir).find((n) => n.startsWith('vitest@'));
  if (!entry) throw new Error('未找到 vitest 依赖目录，请确认依赖已安装');
  const vitestPkg = path.join(pnpmDir, entry, 'node_modules', 'vitest', 'package.json');
  const requireFromVitest = createRequire(vitestPkg);
  return requireFromVitest.resolve('vite');
}

function buildRouteTable(apiDir) {
  const routes = [];
  function walk(dir) {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.name === 'route.ts') {
        const relDir = path.relative(apiDir, path.dirname(full));
        const subParts = relDir ? relDir.split(path.sep).filter(Boolean) : [];
        const urlPath = `/api${subParts.length ? '/' + subParts.join('/') : ''}`;
        const keys = [];
        const regexStr = urlPath
          .split('/')
          .map((seg) => {
            if (!seg) return '';
            if (seg.startsWith('[[...') && seg.endsWith(']]')) {
              keys.push({ name: seg.slice(4, -2), spread: true, optional: true });
              return 'optional-catchall';
            }
            if (seg.startsWith('[...') && seg.endsWith(']')) {
              keys.push({ name: seg.slice(4, -1), spread: true });
              return '(.*)';
            }
            if (seg.startsWith('[') && seg.endsWith(']')) {
              keys.push({ name: seg.slice(1, -1), spread: false });
              return '([^/]+)';
            }
            return seg.replace(/[.*+?^${}()|\\]/g, '\\$&');
          })
          .join('/')
          .replace(/\/optional-catchall$/, '(?:/.*)?');
        routes.push({
          urlPath,
          re: new RegExp(`^${regexStr}$`),
          keys,
          file: full,
          staticScore: urlPath.split('/').filter((s) => s && !s.startsWith('[')).length,
        });
      }
    }
  }
  walk(apiDir);
  routes.sort((a, b) => b.staticScore - a.staticScore || b.urlPath.length - a.urlPath.length);
  return routes;
}

async function readRequestBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks);
}

async function runSeedAgainstLocalHandlers(jsonDir) {
  const apiDir = path.join(ROOT, 'apps', 'web-shell', 'src', 'app', 'api');
  const routes = buildRouteTable(apiDir);
  const viteEntry = resolveViteCreateServer();
  const { createServer } = await import(pathToFileURL(viteEntry).href);
  const { viteAliases } = buildLocalPackageAliases({ celerovaRoot: ROOT });
  const shellSrc = path.join(ROOT, 'apps', 'web-shell', 'src');

  const vite = await createServer({
    configFile: false,
    logLevel: 'error',
    appType: 'custom',
    resolve: {
      alias: [{ find: /^@\//, replacement: shellSrc + '/' }, ...viteAliases],
      dedupe: ['react', 'react-dom'],
    },
    ssr: { external: [] },
    server: { middlewareMode: true, hmr: false, watch: null },
  });

  const moduleCache = new Map();
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const pathname = decodeURIComponent(url.pathname);
      const route = routes.find((r) => r.re.test(pathname));
      if (!route) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'route_not_found', path: pathname }));
        return;
      }
      const method = (req.method || 'GET').toUpperCase();
      const mod = moduleCache.get(route.file) || (await vite.ssrLoadModule('/' + path.relative(ROOT, route.file).split(path.sep).join('/')));
      moduleCache.set(route.file, mod);
      const handler = mod[method];
      if (typeof handler !== 'function') {
        res.writeHead(405, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'method_not_allowed', method, path: pathname }));
        return;
      }

      const match = route.re.exec(pathname);
      const params = {};
      route.keys.forEach((key, idx) => {
        const raw = match?.[idx + 1] ?? '';
        params[key.name] = key.spread ? (raw ? raw.split('/') : []) : raw;
      });

      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) {
        if (['host', 'connection', 'content-length'].includes(k.toLowerCase())) continue;
        if (Array.isArray(v)) v.forEach((item) => headers.append(k, item));
        else if (v !== undefined) headers.set(k, String(v));
      }
      const bodyBuf = method === 'GET' || method === 'HEAD' ? undefined : await readRequestBody(req);
      const webReq = new Request(`http://127.0.0.1:${server.address().port}${req.url || '/'}`, {
        method,
        headers,
        ...(bodyBuf ? { body: bodyBuf } : {}),
      });

      const out = await handler(webReq, { params: Promise.resolve(params) });
      res.statusCode = out?.status ?? 200;
      const setCookies = typeof out?.headers?.getSetCookie === 'function' ? out.headers.getSetCookie() : [];
      out?.headers?.forEach((value, key) => {
        if (key.toLowerCase() === 'set-cookie') return;
        if (key.toLowerCase() === 'transfer-encoding') return;
        res.setHeader(key, value);
      });
      if (setCookies.length > 0) res.setHeader('set-cookie', setCookies);
      const buf = Buffer.from(await out.arrayBuffer());
      res.end(buf);
    } catch (err) {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const port = server.address().port;
  let migratedDb;
  let ok = false;
  try {
    const defaultHandlersMod = await vite.ssrLoadModule('/src/modules/server/default-handlers.ts');
    migratedDb = defaultHandlersMod.getDefaultTaskDatabase();

    const backupsBefore = new Set(
      fs.existsSync(path.dirname(jsonDir))
        ? fs.readdirSync(path.dirname(jsonDir)).filter((f) => f.startsWith(`${path.basename(jsonDir)}-backup-before-seed-`))
        : [],
    );

    log(`已启动进程内临时接口服务（端口 ${port}），开始执行造数…`);
    const seedMod = await vite.ssrLoadModule('/scripts/seed-demo-data.mjs');
    await seedMod.runSeed({ baseUrl: `http://127.0.0.1:${port}`, db: migratedDb });
    ok = true;

    for (const f of fs.readdirSync(path.dirname(jsonDir))) {
      if (f.startsWith(`${path.basename(jsonDir)}-backup-before-seed-`) && !backupsBefore.has(f)) {
        try {
          fs.rmSync(path.join(path.dirname(jsonDir), f), { recursive: true, force: true });
        } catch {
          // ignore cleanup failure
        }
      }
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    const g = globalThis;
    try {
      migratedDb?.close?.();
    } catch {
      // already closed
    }
    try {
      g.__celerovaTaskDb?.close?.();
    } catch {
      // already closed
    }
    delete g.__celerovaTaskDb;
    delete g.__celerovaTaskHandlers;
    delete g.__celerovaProjectHandlers;
    await vite.close();
  }
  if (!ok) throw new Error('造数未正常完成');
  return 0;
}

async function main() {
  if (isPostinstall && !force) {
    if (process.env.SKIP_DEMO_SEED === '1') {
      log('SKIP_DEMO_SEED=1，跳过演示数据初始化。');
      return;
    }
    if (isCi) {
      log('检测到 CI 环境，跳过演示数据初始化（可用 FORCE_DEMO_SEED=1 强制开启）。');
      return;
    }
  }

  const dbFile = resolveDbFile();
  const jsonDir = resolveJsonDir(dbFile);
  fs.mkdirSync(jsonDir, { recursive: true });

  let existingCount = 0;
  try {
    existingCount = countActiveTasks(jsonDir);
  } catch (err) {
    log('JSON 数据读取异常（将尝试通过迁移初始化）：', err instanceof Error ? err.message : String(err));
  }

  if (existingCount > 0 && !force) {
    log(`JSON 数据目录 ${jsonDir} 已有 ${existingCount} 条未归档任务，非首次初始化，跳过造数。`);
    return;
  }
  if (!force && existingCount === 0 && fs.existsSync(dbFile)) {
    log(`检测到旧版 SQLite 文件 ${dbFile}，将在首次启动时自动迁移导入 JSON，跳过重复造数。`);
    return;
  }

  process.env.TASK_DB_PATH = dbFile;
  log(`开始离线初始化演示数据 → ${jsonDir}`);
  const status = await runSeedAgainstLocalHandlers(jsonDir);
  if (status !== 0) {
    throw new Error(`造数失败，退出码 ${status}`);
  }

  try {
    fs.writeFileSync(
      path.join(jsonDir, '.demo-seeded.json'),
      `${JSON.stringify({ seededAt: new Date().toISOString(), jsonDir }, null, 2)}\n`,
    );
  } catch {
    // marker file optional
  }
  log('首次演示数据初始化完成，可启动服务后访问工作台查看。');
}

main().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  if (isPostinstall) {
    console.warn(`[demo-init] 演示数据初始化未完成（不影响依赖安装）：${msg}。可稍后手动运行 pnpm seed:init。`);
    process.exit(0);
  }
  console.error(`[demo-init] 初始化失败：${msg}`);
  process.exit(1);
});
