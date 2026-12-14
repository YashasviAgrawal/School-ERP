import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import * as schema from "./schema";

const globalForDb = globalThis as unknown as { __vpsSql?: postgres.Sql };

function createClient() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set. Copy .env.example to .env.");
  return postgres(url, { max: 10, idle_timeout: 20, onnotice: () => {} });
}

export const sqlClient = globalForDb.__vpsSql ?? createClient();
if (process.env.NODE_ENV !== "production") globalForDb.__vpsSql = sqlClient;

export const db = drizzle(sqlClient, { schema, casing: "snake_case" });

export type DB = typeof db;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type Executor = DB | Tx;
