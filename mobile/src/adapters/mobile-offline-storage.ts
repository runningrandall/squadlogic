/**
 * SQLite-backed key-value storage adapter bridging `expo-sqlite` to
 * `@squadlogic/shared`'s `OfflineStoreEngine` for durable canyon offline storage.
 */

import {
  OfflineStoreEngine,
  type KeyValueStorageAdapter,
  type OfflineStoreEngineOptions,
} from '@squadlogic/shared';
import type { ExpoSqliteModule } from '../types/expo-modules.js';
import { loadExpoModule } from './expo-module-loader.js';

export const DEFAULT_OFFLINE_SQLITE_DB = 'squadlogic-offline-v1.db';
export const DEFAULT_KV_TABLE_NAME = 'squadlogic_kv';

export type SqliteParam = string | number | null;

export interface SqliteKeyValueBackend {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: readonly SqliteParam[]): Promise<unknown>;
  getFirstAsync<T>(
    sql: string,
    params?: readonly SqliteParam[],
  ): Promise<T | null>;
  getAllAsync<T>(sql: string, params?: readonly SqliteParam[]): Promise<T[]>;
}

const VALID_TABLE_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

export async function createExpoSqliteBackend(
  dbName = DEFAULT_OFFLINE_SQLITE_DB,
): Promise<SqliteKeyValueBackend> {
  const mod = await loadExpoModule<ExpoSqliteModule>('expo-sqlite');
  const db = await mod.openDatabaseAsync(dbName);

  return {
    execAsync(sql: string): Promise<void> {
      return db.execAsync(sql);
    },
    runAsync(sql: string, params: readonly SqliteParam[] = []): Promise<unknown> {
      return db.runAsync(sql, ...params);
    },
    getFirstAsync<T>(
      sql: string,
      params: readonly SqliteParam[] = [],
    ): Promise<T | null> {
      return db.getFirstAsync<T>(sql, ...params);
    },
    getAllAsync<T>(
      sql: string,
      params: readonly SqliteParam[] = [],
    ): Promise<T[]> {
      return db.getAllAsync<T>(sql, ...params);
    },
  };
}

export class MobileSqliteStorageAdapter implements KeyValueStorageAdapter {
  private readonly backend: SqliteKeyValueBackend;
  private readonly tableName: string;
  private readonly now: () => number;
  private initPromise: Promise<void> | null = null;

  constructor(
    backend: SqliteKeyValueBackend,
    options: { tableName?: string; now?: () => number } = {},
  ) {
    const tableName = options.tableName ?? DEFAULT_KV_TABLE_NAME;
    if (!VALID_TABLE_NAME_RE.test(tableName)) {
      throw new Error(`Invalid SQLite table name: ${tableName}`);
    }
    this.backend = backend;
    this.tableName = tableName;
    this.now = options.now ?? (() => Date.now());
  }

  private ensureInitialized(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = this.backend
        .execAsync(
          `CREATE TABLE IF NOT EXISTS ${this.tableName} (` +
            'key TEXT PRIMARY KEY NOT NULL, ' +
            'value TEXT NOT NULL, ' +
            'updated_at INTEGER NOT NULL' +
            ');',
        )
        .catch((error: unknown) => {
          this.initPromise = null;
          throw error;
        });
    }
    return this.initPromise;
  }

  async getItem(key: string): Promise<string | null> {
    await this.ensureInitialized();
    const row = await this.backend.getFirstAsync<{ value: string }>(
      `SELECT value FROM ${this.tableName} WHERE key = ?`,
      [key],
    );
    return row ? row.value : null;
  }

  async setItem(key: string, value: string): Promise<void> {
    await this.ensureInitialized();
    await this.backend.runAsync(
      `INSERT OR REPLACE INTO ${this.tableName} (key, value, updated_at) VALUES (?, ?, ?)`,
      [key, value, this.now()],
    );
  }

  async removeItem(key: string): Promise<void> {
    await this.ensureInitialized();
    await this.backend.runAsync(
      `DELETE FROM ${this.tableName} WHERE key = ?`,
      [key],
    );
  }

  async getAllKeys(): Promise<string[]> {
    await this.ensureInitialized();
    const rows = await this.backend.getAllAsync<{ key: string }>(
      `SELECT key FROM ${this.tableName}`,
    );
    return rows.map((row) => row.key);
  }
}

export function createMobileOfflineStore(
  storage: KeyValueStorageAdapter,
  options?: OfflineStoreEngineOptions,
): OfflineStoreEngine {
  return new OfflineStoreEngine(storage, options);
}
