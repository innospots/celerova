import initSqlJs from 'sql.js/dist/sql-wasm-browser.js';
import wasmModule from 'sql.js/dist/sql-wasm.wasm';
import openNextWorker from './.open-next/worker.js';

const g = globalThis as Record<string, unknown>;

g.__CELOVA_INIT_SQLJS__ = () => {
  if (!g.__CELOVA_SQLJS_PROMISE__) {
    g.__CELOVA_SQLJS_PROMISE__ = (async () => {
      const hadLocation = 'location' in g;
      if (!hadLocation) g.location = { href: 'https://celerova-task-platform.workers.dev/' };
      try {
        return await initSqlJs({
          locateFile: (file: string) => file,
          instantiateWasm(imports: Record<string, unknown>, cb: (inst: unknown) => void) {
            const instance = new WebAssembly.Instance(wasmModule as unknown as WebAssembly.Module, imports as WebAssembly.Imports);
            cb(instance);
            return instance.exports as unknown as Record<string, unknown>;
          },
        } as never);
      } finally {
        if (!hadLocation) delete g.location;
      }
    })();
  }
  return g.__CELOVA_SQLJS_PROMISE__ as Promise<unknown>;
};

export default openNextWorker;
