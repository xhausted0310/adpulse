import path from 'node:path';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';

async function main(): Promise<void> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  await migrate(drizzle(pool), { migrationsFolder: path.join(__dirname, 'migrations') });
  await pool.end();
  process.stdout.write('migrations applied\n');
}

main().catch((err: unknown) => {
  process.stderr.write(`migration failed: ${String(err)}\n`);
  process.exit(1);
});
