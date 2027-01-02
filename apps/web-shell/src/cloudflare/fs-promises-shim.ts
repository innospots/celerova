import * as syncShim from "./fs-shim";

export async function readFile(target: unknown, options?: unknown) {
  return syncShim.readFileSync(target, options);
}

export async function access(target: unknown) {
  if (!syncShim.existsSync(target)) {
    const err = new Error(`ENOENT: no such file or directory, open '${String(target)}'`) as NodeJS.ErrnoException;
    err.code = "ENOENT";
    throw err;
  }
}

export async function stat(target: unknown) {
  return syncShim.statSync(target);
}

export async function mkdir() {
  return undefined;
}

export default { readFile, access, stat, mkdir };
