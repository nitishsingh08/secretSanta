import fs from 'node:fs';
import path from 'node:path';
import { createMongoStore } from './stores/mongo-store.js';
import {
  createSqliteDatabase,
  createSqliteStore,
  runInSqliteTransaction,
} from './stores/sqlite-store.js';

/**
 * Load `.env.local` (then `.env`) in local Node runs without overriding
 * environment variables already supplied by the shell or Vercel.
 */
export function loadLocalEnv(cwd = process.cwd()) {
  if (typeof process.loadEnvFile !== 'function') return;
  for (const filename of ['.env.local', '.env']) {
    const filePath = path.join(cwd, filename);
    if (fs.existsSync(filePath)) {
      try {
        process.loadEnvFile(filePath);
      } catch {
        // Ignore malformed optional local env file
      }
    }
  }
}

/**
 * Select and initialize the persistence store:
 * 1. Explicit `mongoUri` -> MongoDB Atlas / MongoDB server
 * 2. Explicit `dbPath` (e.g. ':memory:' in automated tests) -> SQLite
 * 3. `process.env.MONGODB_URI` (Vercel or local `.env.local`) -> MongoDB
 * 4. Fallback -> local SQLite file in `./data/secret-santa.db`
 */
export async function createDataStore({ dbPath, mongoUri, mongoDbName } = {}) {
  const effectiveMongoUri = mongoUri || (!dbPath ? process.env.MONGODB_URI : '');

  if (effectiveMongoUri) {
    const store = await createMongoStore({
      uri: effectiveMongoUri,
      dbName: mongoDbName || process.env.MONGODB_DB,
    });
    await store.init();
    return store;
  }

  const store = await createSqliteStore(dbPath);
  await store.init();
  return store;
}

// Re-export legacy SQLite helpers for backward compatibility
export const createDatabase = createSqliteDatabase;
export const runInTransaction = runInSqliteTransaction;
