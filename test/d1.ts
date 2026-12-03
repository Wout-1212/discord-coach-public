import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type { D1, D1Statement } from "../src/types.ts";

/**
 * D1 for tests: Node's built-in SQLite with the migrations in migrations/ applied, behind the
 * same small interface the Worker uses (types.ts D1). Real SQL, so a bad query fails here too.
 */
export function makeD1(): { db: D1; sql: DatabaseSync } {
  const sql = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
    sql.exec(readFileSync(new URL(file, dir), "utf8"));
  }
  const statement = (query: string, values: unknown[] = []): D1Statement => ({
    bind: (...next) => statement(query, next),
    first: async <T>() => (sql.prepare(query).get(...(values as never[])) as T | undefined) ?? null,
    all: async <T>() => ({ results: sql.prepare(query).all(...(values as never[])) as T[] }),
    run: async () => {
      const r = sql.prepare(query).run(...(values as never[]));
      return { meta: { last_row_id: Number(r.lastInsertRowid), changes: Number(r.changes) } };
    },
  });
  const db: D1 = {
    prepare: (query) => statement(query),
    batch: async (statements) => {
      sql.exec("BEGIN");
      try {
        const results = [];
        for (const s of statements) results.push(await s.run());
        sql.exec("COMMIT");
        return results;
      } catch (err) {
        sql.exec("ROLLBACK");
        throw err;
      }
    },
  };
  return { db, sql };
}
