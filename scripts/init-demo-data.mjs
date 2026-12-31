#!/usr/bin/env node
/**
 * 首次安装依赖时离线初始化演示数据（无需预先启动 Next 服务）：
 * - 空库/无任务时：用 Vite SSR 加载 apps/web-shell 的 route.ts 处理器，临时起一个随机端口的本地 HTTP 服务，
 *   复用 scripts/seed-demo-data.mjs 完成全套造数（项目、任务、标签、自定义字段、里程碑、成员/Bot、Run、审核、评论、过滤标签、消息等）。
 * - 非空库（已有未归档任务）默认跳过，绝不重复造数或覆盖已有数据；--force 可手动强制追加造数。
 * - --postinstall 模式下：遇 CI 或 SKIP_DEMO_SEED=1 自动跳过（FORCE_DEMO_SEED=1 可强制），任何异常仅告警并以退出码 0 结束，不阻断依赖安装。
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import Database from 'better-sqlite3';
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

function countActiveTasks(dbFile) {
  if (!fs.existsSync(dbFile) || fs.statSync(dbFile).size === 0) return 0;
  const db = new Database(dbFile, { readonly: true, fileMustExist: true });
  try {
    const hasTable = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'task'").get();
    if (!hasTable) return 0;
    try {
      return db.prepare('SELECT COUNT(*) AS c FROM task WHERE archived_at IS NULL').get().c;
    } catch {
      return db.prepare('SELECT COUNT(*) AS c FROM task').get().c;
    }
  } finally {
    db.close();
  }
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

async function runSeedAgainstLocalHandlers(dbFile) {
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
    ssr: { external: ['better-sqlite3'] },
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
  // 提前触发 SQLite 迁移与基础种子（login 接口本身不读写库），确保后续直接 SQL 写表可用
  const defaultHandlersMod = await vite.ssrLoadModule('/src/modules/server/default-handlers.ts');
  const migratedDb = defaultHandlersMod.getDefaultTaskDatabase();

  const dbDir = path.dirname(dbFile);
  const dbBase = path.basename(dbFile).replace(/\.sqlite$/, '');
  const backupsBefore = new Set(fs.readdirSync(dbDir).filter((f) => f.startsWith(`${dbBase}-backup-before-seed-`)));

  let childStatus = 1;
  try {
    log(`已启动进程内临时接口服务（端口 ${port}），开始执行 seed-demo-data.mjs…`);
    const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'seed-demo-data.mjs')], {
      cwd: ROOT,
      stdio: 'inherit',
      env: {
        ...process.env,
        TASK_DB_PATH: dbFile,
        SEED_BASE_URL: `http://127.0.0.1:${port}`,
      },
    });
    const [code, signal] = await once(child, 'close');
    childStatus = code ?? (signal ? 1 : 0);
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

    // 首次初始化前的空库备份没有保留价值，清理本次运行新增的备份文件
    for (const f of fs.readdirSync(dbDir)) {
      if (f.startsWith(`${dbBase}-backup-before-seed-`) && !backupsBefore.has(f)) {
        try {
          fs.rmSync(path.join(dbDir, f), { force: true });
        } catch {
          // ignore cleanup failure
        }
      }
    }
  }
  return childStatus;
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
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });

  let existingCount = 0;
  try {
    existingCount = countActiveTasks(dbFile);
  } catch (err) {
    log('数据库文件读取异常（将尝试通过迁移初始化）：', err instanceof Error ? err.message : String(err));
  }

  if (existingCount > 0 && !force) {
    log(`数据库 ${dbFile} 已有 ${existingCount} 条未归档任务，非首次初始化，跳过造数。`);
    return;
  }

  process.env.TASK_DB_PATH = dbFile;
  log(`开始离线初始化演示数据 → ${dbFile}`);
  const status = await runSeedAgainstLocalHandlers(dbFile);
  if (status !== 0) {
    throw new Error(`seed-demo-data.mjs 退出码 ${status}`);
  }

  try {
    fs.writeFileSync(
      path.join(path.dirname(dbFile), '.demo-seeded.json'),
      JSON.stringify({ seededAt: new Date().toISOString(), dbFile }, null, 2),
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
