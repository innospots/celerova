declare module 'sql.js/dist/sql-asm.js' {
  export interface SqlJsStatement {
    bind(params?: unknown): void;
    step(): boolean;
    getAsObject(): Record<string, unknown>;
    run(params?: unknown): void;
    free(): boolean;
    reset(): void;
  }

  export interface SqlJsDatabase {
    run(sql: string, params?: unknown): void;
    exec(sql: string): Array<{ columns: string[]; values: unknown[][] }>;
    prepare(sql: string): SqlJsStatement;
    close(): void;
    export(): Uint8Array;
  }

  export interface SqlJsModuleType {
    Database: new (data?: Uint8Array) => SqlJsDatabase;
  }

  export default function initSqlJs(config?: unknown): Promise<SqlJsModuleType>;
}

declare module 'sql.js/dist/sql-wasm-browser.js' {
  export { default, SqlJsStatement, SqlJsDatabase, SqlJsModuleType } from 'sql.js/dist/sql-asm.js';
}
