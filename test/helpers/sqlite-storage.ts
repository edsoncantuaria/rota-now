/* Node-side stand-in for the Durable Object SqlStorage, backed by node:sqlite (tests only). */
import { DatabaseSync } from 'node:sqlite';
import type { SqlStorageLike, SqlValue, StorageLike } from '../../src/db/durable';

class Cursor<T extends Record<string, unknown>> {
  private readonly rows: T[];
  constructor(
    readonly columnNames: string[],
    rows: T[],
    readonly rowsRead: number,
    readonly rowsWritten: number,
  ) {
    this.rows = rows;
  }
  toArray(): T[] {
    return this.rows;
  }
  one(): T {
    return this.rows[0] as T;
  }
  *raw(): IterableIterator<SqlValue[]> {
    for (const row of this.rows)
      yield this.columnNames.map((name) => (row as Record<string, unknown>)[name] as SqlValue);
  }
  [Symbol.iterator](): IterableIterator<T> {
    return this.rows[Symbol.iterator]();
  }
}

function plain(row: Record<string, unknown>): Record<string, unknown> {
  return { ...row };
}

export function createSqliteStorage(): StorageLike {
  const database = new DatabaseSync(':memory:');
  let depth = 0;
  const sql: SqlStorageLike = {
    exec<T extends Record<string, unknown>>(query: string, ...bindings: unknown[]): Cursor<T> {
      if (bindings.length === 0 && /;\s*\S/.test(query.trim().replace(/;\s*$/, ';'))) {
        // Several statements without bindings: node:sqlite's exec runs them all.
        database.exec(query);
        return new Cursor<T>([], [], 0, 0);
      }
      let statement;
      try {
        statement = database.prepare(query);
      } catch {
        database.exec(query);
        return new Cursor<T>([], [], 0, 0);
      }
      const columns = statement.columns().map((column) => column.name);
      const rows = statement
        .all(...(bindings as never[]))
        .map((row) => plain(row as Record<string, unknown>)) as T[];
      const changes =
        columns.length === 0
          ? Number(
              (
                database.prepare('SELECT changes() AS changes').get() as {
                  changes?: number;
                }
              ).changes ?? 0,
            )
          : 0;
      return new Cursor<T>(columns, rows, rows.length, changes);
    },
  };
  return {
    sql,
    transactionSync<T>(closure: () => T): T {
      if (depth > 0) {
        return closure();
      }
      depth += 1;
      database.exec('BEGIN');
      try {
        const result = closure();
        database.exec('COMMIT');
        return result;
      } catch (error) {
        database.exec('ROLLBACK');
        throw error;
      } finally {
        depth -= 1;
      }
    },
  };
}
