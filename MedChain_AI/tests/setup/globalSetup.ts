import fs from "node:fs";
import path from "node:path";
import pg from "pg";

/**
 * Integration tests run against a real PostgreSQL database that is wiped and rebuilt from the
 * project's own migration SQL. NEVER point TEST_DATABASE_URL at data you care about.
 *   TEST_DATABASE_URL=postgresql://user:pass@localhost:5432/medchain_test
 */
export default async function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    console.warn("[tests] TEST_DATABASE_URL is not set: database integration tests will be skipped.");
    return;
  }
  if (!/test/i.test(new URL(url).pathname)) throw new Error("Refusing to wipe a database whose name does not contain 'test'.");
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  const dir = path.resolve("prisma/migrations");
  for (const name of fs.readdirSync(dir).filter((d) => fs.statSync(path.join(dir, d)).isDirectory()).sort()) {
    await client.query(fs.readFileSync(path.join(dir, name, "migration.sql"), "utf8"));
  }
  await client.end();
}
