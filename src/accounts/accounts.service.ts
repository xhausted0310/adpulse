import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DB } from '../database/database.constants';
import type { Database } from '../database/database.module';
import { AdAccount, adAccounts } from '../database/schema';
import type { CreateAccountDto } from './accounts.dto';

@Injectable()
export class AccountsService {
  constructor(@Inject(DB) private readonly db: Database) {}

  /** Idempotent: registering the same (platform, externalId) twice returns the existing row. */
  async create(dto: CreateAccountDto): Promise<AdAccount> {
    const [row] = await this.db
      .insert(adAccounts)
      .values(dto)
      .onConflictDoUpdate({
        target: [adAccounts.platform, adAccounts.externalId],
        set: { name: dto.name, isActive: true },
      })
      .returning();
    return row;
  }

  list(): Promise<AdAccount[]> {
    return this.db.select().from(adAccounts).orderBy(adAccounts.createdAt);
  }

  listActive(): Promise<AdAccount[]> {
    return this.db.select().from(adAccounts).where(eq(adAccounts.isActive, true));
  }

  async get(id: string): Promise<AdAccount> {
    const [row] = await this.db.select().from(adAccounts).where(eq(adAccounts.id, id));
    if (!row) throw new NotFoundException(`Account ${id} not found`);
    return row;
  }

  async deactivate(id: string): Promise<void> {
    await this.db.update(adAccounts).set({ isActive: false }).where(eq(adAccounts.id, id));
  }
}
