import { PACTOR_VIRTUAL_FILES } from "./pactor-virtual-fs-data";

const PREFIX = ".generated/pactor/";
const normalizedPrefix = PREFIX.replace("/", "\\");

function resolveKey(target: unknown): string | null {
  if (typeof target !== "string" && !(target instanceof URL)) return null;
  const raw = typeof target === "string" ? target : target.pathname;
  const slash = raw.replace(/\\/g, "/");
  const idx = slash.indexOf(PREFIX);
  if (idx !== -1) return slash.slice(idx + PREFIX.length);
  const backIdx = raw.indexOf(normalizedPrefix);
  if (backIdx !== -1) return raw.slice(backIdx + normalizedPrefix.length).replace(/\\/g, "/");
  return null;
}

function enoent(target: unknown): NodeJS.ErrnoException {
  const err = new Error(`ENOENT: no such file or directory, open '${String(target)}'`) as NodeJS.ErrnoException;
  err.code = "ENOENT";
  err.syscall = "open";
  return err;
}

export function readFileSync(target: unknown, options?: unknown): string {
  const key = resolveKey(target);
  const content = key !== null ? PACTOR_VIRTUAL_FILES[key] : undefined;
  if (content === undefined) throw enoent(target);
  if (options && typeof options === "object" && "encoding" in options) {
    const enc = (options as { encoding?: string | null }).encoding;
    if (enc === null || enc === undefined) return content;
  }
  return content;
}

export function existsSync(target: unknown): boolean {
  const key = resolveKey(target);
  return key !== null && Object.prototype.hasOwnProperty.call(PACTOR_VIRTUAL_FILES, key);
}

export function statSync(target: unknown) {
  const key = resolveKey(target);
  const content = key !== null ? PACTOR_VIRTUAL_FILES[key] : undefined;
  if (content === undefined) throw enoent(target);
  return {
    size: content.length,
    isFile: () => true,
    isDirectory: () => false,
    isSymbolicLink: () => false,
  };
}

export function readdirSync(target: unknown): string[] {
  const raw = String(target).replace(/\\/g, "/");
  const idx = raw.indexOf(PREFIX);
  if (idx === -1) throw enoent(target);
  const base = raw.slice(idx + PREFIX.length).replace(/\/$/, "");
  const out = new Set<string>();
  for (const file of Object.keys(PACTOR_VIRTUAL_FILES)) {
    const rest = base ? (file.startsWith(base + "/") ? file.slice(base.length + 1) : null) : file;
    if (rest) out.add(rest.split("/")[0]);
  }
  return [...out];
}

export function mkdirSync(): void {
  // in-memory virtual fs: nothing to create
}

export function writeFileSync(): never {
  throw new Error("EROFS: read-only virtual file system on Cloudflare Workers");
}

export const promises = {
  async readFile(target: unknown, options?: unknown) {
    return readFileSync(target, options);
  },
  async access(target: unknown) {
    if (!existsSync(target)) throw enoent(target);
  },
  async stat(target: unknown) {
    return statSync(target);
  },
  async mkdir() {
    return undefined;
  },
};

export default {
  readFileSync,
  existsSync,
  statSync,
  readdirSync,
  mkdirSync,
  writeFileSync,
  promises,
};
