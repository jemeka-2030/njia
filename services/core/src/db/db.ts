import { Pool, QueryResult, QueryResultRow } from 'pg';

export const DB: unique symbol = Symbol('DB');

export type QueryFn = <R extends QueryResultRow = QueryResultRow>(text: string, params?: unknown[]) => Promise<QueryResult<R>>;
export type Tx = QueryFn;

export interface Db {
  pool: Pool;
  query: QueryFn;
  /** Runs `fn` in a transaction; commits on success, rolls back on any throw. */
  tx<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export function createDb(connectionString: string, max = 10): Db {
  const pool = new Pool({ connectionString, max, idleTimeoutMillis: 30_000 });
  pool.on('error', (err) => {
    // Idle client errors must not crash the process.
    console.error('postgres pool error', err);
  });
  const query: QueryFn = (text, params) => pool.query(text, params);
  return {
    pool,
    query,
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const q: QueryFn = (text, params) => client.query(text, params);
        const result = await fn(q);
        await client.query('COMMIT');
        return result;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}
