import * as path from "path";
import * as fs from "fs/promises";
import { Client } from "pg";

export async function readSqlFile(relPath: string): Promise<string> {
  const abs = path.resolve(process.cwd(), relPath);
  return fs.readFile(abs, "utf8");
}

export async function findMigrationSql(): Promise<string> {
  const candidates = [
    "db/migration.sql",
    "db/migrate.sql",
    "db/migrations/001_init.sql",
    "db/migrations/V1__init.sql",
    "db/schema.sql",
  ];
  for (const rel of candidates) {
    try {
      return await readSqlFile(rel);
    } catch {
      // not found
    }
  }
  throw new Error(
    `No migration SQL file found. Expected one of: ${candidates.join(", ")}`
  );
}

export async function findSeedSql(): Promise<string> {
  const candidates = [
    "db/seed.sql",
    "db/seeds/markets.sql",
    "db/seeds/seed.sql",
  ];
  for (const rel of candidates) {
    try {
      return await readSqlFile(rel);
    } catch {
      // not found
    }
  }
  throw new Error("No seed SQL file found. Expected one of: db/seed.sql");
}

export const TEST_DB_URL =
  process.env.TEST_DATABASE_URL ||
  "postgresql://postgres:postgres@localhost:5432/voda_demo_test";

export async function getClient(): Promise<Client> {
  const client = new Client({ connectionString: TEST_DB_URL });
  await client.connect();
  return client;
}

export async function tableNames(client: Client): Promise<string[]> {
  const result = await client.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
  );
  return result.rows.map((r) => r.tablename);
}

export async function columnNames(
  client: Client,
  table: string
): Promise<string[]> {
  const result = await client.query<{ column_name: string }>(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1
     ORDER BY ordinal_position`,
    [table]
  );
  return result.rows.map((r) => r.column_name);
}

export interface FkRow {
  table_name: string;
  constraint_name: string;
  column_name: string;
  foreign_table_name: string;
  foreign_column_name: string;
}

export async function foreignKeys(client: Client): Promise<FkRow[]> {
  const result = await client.query<FkRow>(`
    SELECT
      tc.table_name,
      tc.constraint_name,
      kcu.column_name,
      ccu.table_name  AS foreign_table_name,
      ccu.column_name AS foreign_column_name
    FROM information_schema.table_constraints AS tc
    JOIN information_schema.key_column_usage AS kcu
      ON tc.constraint_name = kcu.constraint_name
      AND tc.table_schema   = kcu.table_schema
    JOIN information_schema.constraint_column_usage AS ccu
      ON ccu.constraint_name = tc.constraint_name
      AND ccu.table_schema   = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY'
      AND tc.table_schema    = 'public'
    ORDER BY tc.table_name, kcu.column_name
  `);
  return result.rows;
}

export async function migrationFileExists(): Promise<boolean> {
  const fs = await import("fs/promises");
  const path = await import("path");

  const candidates = [
    "db/migration.sql",
    "db/migrate.sql",
    "db/migrations/001_init.sql",
    "db/migrations/V1__init.sql",
    "db/schema.sql",
    "prisma/migrations",
  ];

  for (const rel of candidates) {
    const abs = path.resolve(process.cwd(), rel);
    try {
      await fs.access(abs);
      return true;
    } catch {
      // not found — continue
    }
  }
  return false;
}

export async function seedFileExists(): Promise<boolean> {
  const fs = await import("fs/promises");
  const path = await import("path");

  const candidates = [
    "db/seed.sql",
    "db/seeds/markets.sql",
    "db/seeds/seed.sql",
    "db/seed.ts",
    "prisma/seed.ts",
  ];

  for (const rel of candidates) {
    const abs = path.resolve(process.cwd(), rel);
    try {
      await fs.access(abs);
      return true;
    } catch {
      // not found
    }
  }
  return false;
}
