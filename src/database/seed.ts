import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { adAccounts } from './schema';

/** Demo accounts for the mock platforms so `docker compose up` shows data immediately. */
async function main(): Promise<void> {
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool);
  await db
    .insert(adAccounts)
    .values([
      {
        platform: 'facebook',
        externalId: '1000001',
        name: 'Demo FB — Mobile Game',
        currency: 'USD',
      },
      {
        platform: 'google_ads',
        externalId: '123-456-7890',
        name: 'Demo Google Ads — Search',
        currency: 'USD',
      },
      { platform: 'tiktok', externalId: '7000000001', name: 'Demo TikTok — UA', currency: 'USD' },
    ])
    .onConflictDoNothing();
  await pool.end();
  process.stdout.write('seed complete\n');
}

main().catch((err: unknown) => {
  process.stderr.write(`seed failed: ${String(err)}\n`);
  process.exit(1);
});
