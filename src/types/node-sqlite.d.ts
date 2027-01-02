declare module 'node:sqlite' {
  export type SQLOutputValue = null | number | bigint | string;
  export type SQLInputValue = null | number | bigint | string | boolean;

  export class StatementSync {
    run(...anonymousParameters: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
    get(...anonymousParameters: unknown[]): Record<string, unknown> | undefined;
    all(...anonymousParameters: unknown[]): Array<Record<string, unknown>>;
  }

  export class DatabaseSync {
    constructor(path?: string | Buffer | URL, options?: { open?: boolean; readOnly?: boolean; enableForeignKeyConstraints?: boolean });
    open(): void;
    close(): void;
    exec(sql: string): void;
    prepare(sql: string): StatementSync;
  }
}
