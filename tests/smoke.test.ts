import { describe, expect, it } from 'vitest';
import { DatabaseSync } from 'node:sqlite';

describe('celerova baseline tooling', () => {
  it('node:sqlite in-memory SQL execution works', () => {
    const db = new DatabaseSync(':memory:');
    expect(db.prepare('SELECT 1 + 1 AS v').get()).toEqual({ v: 2 });
    db.close();
  });
});
