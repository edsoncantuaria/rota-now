/* D1-compatible adapters: one talks to the SQLite Durable Object (DemoDatabase) over fetch,
 * the other executes directly against a SqlStorage for code running inside the object. */
import { DEMO_DB_NAME } from '../demo';
import { base64ToBytes, bytesToBase64 } from '../lib/photo';

export type SqlValue = string | number | null | ArrayBuffer | ArrayBufferView;

interface WireResult {
  results: Record<string, unknown>[];
  columns: string[];
  meta: Record<string, unknown>;
}

export interface SqlOutcome {
  results: Record<string, unknown>[];
  columns: string[];
  raw: SqlValue[][];
  meta: {
    duration: number;
    changes: number;
    last_row_id: number;
    changed_db: boolean;
    size_after: number;
    rows_read: number;
    rows_written: number;
  };
}

interface SqlCursorLike<T = Record<string, unknown>> {
  toArray(): T[];
  one(): T;
  raw(): IterableIterator<SqlValue[]>;
  columnNames: string[];
  rowsRead?: number;
  rowsWritten?: number;
}

export interface SqlStorageLike {
  exec<T extends Record<string, unknown>>(query: string, ...bindings: unknown[]): SqlCursorLike<T>;
}

export interface StorageLike {
  sql: SqlStorageLike;
  transactionSync<T>(closure: () => T): T;
}

const isBinary = (value: unknown): value is ArrayBuffer | ArrayBufferView =>
  value instanceof ArrayBuffer || ArrayBuffer.isView(value);

function toBytes(value: ArrayBuffer | ArrayBufferView): Uint8Array {
  return value instanceof ArrayBuffer
    ? new Uint8Array(value)
    : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
}

/** JSON-safe encoding for bound values and returned rows (blobs travel as base64). */
export function encodeValue(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'bigint') return Number(value);
  if (isBinary(value)) return { $blob: bytesToBase64(toBytes(value)) };
  return value;
}

export function decodeValue(value: unknown): unknown {
  if (value && typeof value === 'object' && '$blob' in value) {
    const blob = (value as { $blob: unknown }).$blob;
    if (typeof blob === 'string') return base64ToBytes(blob);
  }
  return value;
}

export const encodeParams = (params: unknown[]): unknown[] => params.map(encodeValue);

function decodeRow(row: Record<string, unknown>): Record<string, unknown> {
  for (const key of Object.keys(row)) row[key] = decodeValue(row[key]);
  return row;
}

/** Executes one statement against a SqlStorage, producing D1-shaped rows and meta. */
export function runStatement(
  storage: StorageLike,
  sql: string,
  params: unknown[],
  options: { raw?: boolean; meta?: boolean } = {},
): SqlOutcome {
  const started = performance.now();
  const cursor = storage.sql.exec(sql, ...params.map(decodeValue));
  const columns = cursor.columnNames ?? [];
  const rawRows = options.raw ? [...cursor.raw()] : [];
  const rows = options.raw ? [] : (cursor.toArray() as Record<string, unknown>[]);
  const rowsRead = cursor.rowsRead ?? rows.length;
  const rowsWritten = cursor.rowsWritten ?? (options.meta ? 0 : 0);
  let changes = rowsWritten;
  let lastRowId = 0;
  if (options.meta) {
    // changes() and last_insert_rowid() reflect the statement just executed.
    const info = storage.sql
      .exec('SELECT changes() AS changes, last_insert_rowid() AS last_row_id')
      .toArray()[0] as { changes?: number; last_row_id?: number } | undefined;
    changes = Number(info?.changes ?? rowsWritten);
    lastRowId = Number(info?.last_row_id ?? 0);
  }
  const duration = performance.now() - started;
  return {
    results: rows,
    columns,
    raw: rawRows,
    meta: {
      duration,
      changes,
      last_row_id: lastRowId,
      changed_db: changes > 0,
      size_after: 0,
      rows_read: rowsRead,
      rows_written: changes,
    },
  };
}

function d1Result<T>(outcome: SqlOutcome, raw?: { columnNames?: boolean }): D1Result<T> {
  const results = (raw
    ? raw.columnNames
      ? [outcome.columns, ...outcome.raw]
      : outcome.raw
    : outcome.results) as unknown as T[];
  return {
    success: true,
    results,
    meta: outcome.meta as unknown as D1Meta & Record<string, unknown>,
  };
}

/** D1Database over a live SqlStorage (used inside the Durable Object for seeding/migrations). */
export function sqliteDatabase(storage: StorageLike): D1Database {
  class LocalStatement implements D1PreparedStatement {
    constructor(
      private readonly sql: string,
      private readonly params: unknown[] = [],
    ) {}
    bind(...values: unknown[]): D1PreparedStatement {
      return new LocalStatement(this.sql, values);
    }
    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const outcome = runStatement(storage, this.sql, this.params);
      const row = outcome.results[0];
      if (!row) return null;
      return (colName === undefined ? row : (row[colName] ?? null)) as T | null;
    }
    async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
      return d1Result<T>(runStatement(storage, this.sql, this.params, { meta: true }));
    }
    async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
      return d1Result<T>(runStatement(storage, this.sql, this.params));
    }
    async raw<T = unknown[]>(options?: {
      columnNames?: boolean;
    }): Promise<T[] & [string[], ...T[]]>;
    async raw<T = unknown[]>(options?: { columnNames: true }): Promise<[string[], ...T[]]>;
    async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
      return d1Result<T>(runStatement(storage, this.sql, this.params, { raw: true }), options ?? {})
        .results as T[];
    }
  }
  const prepare = (query: string): D1PreparedStatement => new LocalStatement(query);
  const batch = async <T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> => {
    const prepared = statements.map((statement) => {
      if (!(statement instanceof LocalStatement))
        throw new Error('statement from another database');
      return statement as unknown as { sql: string; params: unknown[] };
    });
    return storage.transactionSync(() =>
      prepared.map((statement) =>
        d1Result<T>(runStatement(storage, statement.sql, statement.params, { meta: true })),
      ),
    );
  };
  const exec = async (query: string): Promise<D1ExecResult> => {
    const started = performance.now();
    storage.sql.exec(query);
    const count = query.split(';').filter((part) => part.trim().length > 0).length;
    return { count, duration: performance.now() - started };
  };
  return {
    prepare,
    batch,
    exec,
    withSession: () =>
      ({ prepare, batch, getBookmark: () => null }) as unknown as D1DatabaseSession,
    dump: async () => {
      throw new Error('dump_not_supported');
    },
  } as unknown as D1Database;
}

interface RemoteOutcome extends WireResult {
  raw?: SqlValue[][];
}

/** D1Database bound to the DemoDatabase Durable Object; one stub lookup per namespace. */
export function durableDatabase(
  namespace: DurableObjectNamespace,
  name = DEMO_DB_NAME,
): D1Database {
  const cached = remoteCache.get(namespace);
  if (cached) return cached;
  const db = createRemoteDatabase(namespace, name);
  remoteCache.set(namespace, db);
  return db;
}

const remoteCache = new WeakMap<DurableObjectNamespace, D1Database>();

async function callObject(
  namespace: DurableObjectNamespace,
  name: string,
  path: string,
  body: unknown,
): Promise<unknown> {
  const stub = namespace.get(namespace.idFromName(name));
  const response = await stub.fetch(`https://demo-db.internal${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  let data: Record<string, unknown> = {};
  try {
    data = JSON.parse(text) as Record<string, unknown>;
  } catch {
    data = { error: text || `upstream ${response.status}` };
  }
  if (!response.ok || typeof data.error === 'string') {
    throw new Error(typeof data.error === 'string' ? data.error : `upstream ${response.status}`);
  }
  return data;
}

function remoteResult(outcome: RemoteOutcome): SqlOutcome {
  const results = (outcome.results ?? []).map((row) => decodeRow(row));
  const raw = (outcome.raw ?? []).map((row) => row.map(decodeValue) as SqlValue[]);
  const meta = outcome.meta ?? {};
  return {
    results,
    columns: outcome.columns ?? [],
    raw,
    meta: {
      duration: Number(meta.duration ?? 0),
      changes: Number(meta.changes ?? 0),
      last_row_id: Number(meta.last_row_id ?? 0),
      changed_db: Boolean(meta.changed_db),
      size_after: Number(meta.size_after ?? 0),
      rows_read: Number(meta.rows_read ?? 0),
      rows_written: Number(meta.rows_written ?? 0),
    },
  };
}

function createRemoteDatabase(namespace: DurableObjectNamespace, name: string): D1Database {
  class RemoteStatement implements D1PreparedStatement {
    constructor(
      private readonly sql: string,
      private readonly params: unknown[] = [],
    ) {}
    bind(...values: unknown[]): D1PreparedStatement {
      return new RemoteStatement(this.sql, values);
    }
    async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
      const outcome = remoteResult(
        (await callObject(namespace, name, '/query', {
          sql: this.sql,
          params: encodeParams(this.params),
        })) as RemoteOutcome,
      );
      const row = outcome.results[0];
      if (!row) return null;
      return (colName === undefined ? row : (row[colName] ?? null)) as T | null;
    }
    async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
      const outcome = remoteResult(
        (await callObject(namespace, name, '/query', {
          sql: this.sql,
          params: encodeParams(this.params),
          meta: true,
        })) as RemoteOutcome,
      );
      return d1Result<T>(outcome);
    }
    async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
      const outcome = remoteResult(
        (await callObject(namespace, name, '/query', {
          sql: this.sql,
          params: encodeParams(this.params),
        })) as RemoteOutcome,
      );
      return d1Result<T>(outcome);
    }
    async raw<T = unknown[]>(options?: {
      columnNames?: boolean;
    }): Promise<T[] & [string[], ...T[]]>;
    async raw<T = unknown[]>(options?: { columnNames: true }): Promise<[string[], ...T[]]>;
    async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
      const outcome = remoteResult(
        (await callObject(namespace, name, '/query', {
          sql: this.sql,
          params: encodeParams(this.params),
          raw: true,
        })) as RemoteOutcome,
      );
      return d1Result<T>(outcome, options ?? {}).results as T[];
    }
  }
  const prepare = (query: string): D1PreparedStatement => new RemoteStatement(query);
  const batch = async <T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> => {
    const prepared = statements.map((statement) => {
      if (!(statement instanceof RemoteStatement))
        throw new Error('statement from another database');
      return statement as unknown as { sql: string; params: unknown[] };
    });
    const data = (await callObject(namespace, name, '/batch', {
      statements: prepared.map((statement) => ({
        sql: statement.sql,
        params: encodeParams(statement.params),
      })),
    })) as { results: RemoteOutcome[] };
    return data.results.map((outcome) => d1Result<T>(remoteResult(outcome)));
  };
  const exec = async (query: string): Promise<D1ExecResult> => {
    const data = (await callObject(namespace, name, '/exec', { query })) as D1ExecResult;
    return { count: Number(data.count ?? 0), duration: Number(data.duration ?? 0) };
  };
  return {
    prepare,
    batch,
    exec,
    withSession: () =>
      ({ prepare, batch, getBookmark: () => null }) as unknown as D1DatabaseSession,
    dump: async () => {
      throw new Error('dump_not_supported');
    },
  } as unknown as D1Database;
}
