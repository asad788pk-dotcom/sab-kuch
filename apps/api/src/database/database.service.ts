import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool, PoolClient, QueryResultRow } from 'pg';
import { env } from '../config/env';

/** Thin pg wrapper. Raw SQL on purpose: PostGIS queries don't fit ORMs well. */
@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly pool = new Pool({ connectionString: env.DATABASE_URL, max: 20 });

  query<T extends QueryResultRow = any>(sql: string, params: unknown[] = [], client?: PoolClient) {
    return (client ?? this.pool).query<T>(sql, params);
  }

  async one<T extends QueryResultRow = any>(sql: string, params: unknown[] = [], client?: PoolClient): Promise<T | null> {
    const r = await this.query<T>(sql, params, client);
    return r.rows[0] ?? null;
  }

  /** Run fn inside one transaction. */
  async tx<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query('BEGIN');
      const out = await fn(c);
      await c.query('COMMIT');
      return out;
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  }

  onModuleDestroy() {
    return this.pool.end();
  }
}
