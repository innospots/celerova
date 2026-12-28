import { describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';

describe('celerova baseline tooling', () => {
  it('vitest and better-sqlite3 native binding work', () => {
    const db = new Database(':memory:');
    expect(db.prepare('SELECT 1 + 1 AS v').get()).toEqual({ v: 2 });
    db.close();
  });
});
