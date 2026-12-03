import { createHash } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { and, desc, eq } from 'drizzle-orm';
import { DB } from '../../database/database.constants';
import type { Database } from '../../database/database.module';
import { PromptVersion, promptVersions } from '../../database/schema';
import { campaignInsightsV1 } from './campaign-insights.v1';
import { campaignInsightsV2 } from './campaign-insights.v2';
import type { PromptDefinition } from './prompt-definition';

export const PROMPT_DEFINITIONS: PromptDefinition[] = [campaignInsightsV1, campaignInsightsV2];

export const promptChecksum = (p: Pick<PromptDefinition, 'system' | 'template'>) =>
  createHash('sha256').update(p.system).update('\u0000').update(p.template).digest('hex');

export class PromptRenderError extends Error {}

export function renderTemplate(template: string, vars: Record<string, string | number>): string {
  const missing = new Set<string>();
  const out = template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    if (!(key in vars)) {
      missing.add(key);
      return '';
    }
    return String(vars[key]);
  });
  if (missing.size)
    throw new PromptRenderError(`Missing prompt variables: ${[...missing].join(', ')}`);
  return out;
}

/**
 * Prompt versioning:
 *  - prompts live in code (reviewed in PRs) and are synced to the DB on boot;
 *  - a published (name, version) is immutable — changing its text without
 *    bumping the version fails the boot (checksum mismatch);
 *  - which version is "active" is a DB flag, so rollouts/rollbacks need no deploy;
 *  - every stored insight references the exact prompt version that produced it.
 */
@Injectable()
export class PromptRegistry implements OnApplicationBootstrap {
  private readonly logger = new Logger(PromptRegistry.name);

  constructor(@Inject(DB) private readonly db: Database) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.syncDefinitions(PROMPT_DEFINITIONS);
  }

  async syncDefinitions(defs: PromptDefinition[]): Promise<void> {
    for (const def of defs) {
      const checksum = promptChecksum(def);
      const [existing] = await this.db
        .select()
        .from(promptVersions)
        .where(and(eq(promptVersions.name, def.name), eq(promptVersions.version, def.version)));
      if (existing && existing.checksum !== checksum) {
        throw new Error(
          `Prompt ${def.name}@v${def.version} was modified after publishing; bump the version instead`,
        );
      }
      if (!existing) {
        await this.db
          .insert(promptVersions)
          .values({ ...def, checksum })
          .onConflictDoNothing();
        this.logger.log({ name: def.name, version: def.version }, 'prompt version registered');
      }
    }
    // Activate the newest version of any prompt that has no active version yet.
    for (const name of new Set(defs.map((d) => d.name))) {
      const active = await this.findActive(name);
      if (!active) {
        const [latest] = await this.db
          .select()
          .from(promptVersions)
          .where(eq(promptVersions.name, name))
          .orderBy(desc(promptVersions.version))
          .limit(1);
        if (latest) await this.activate(name, latest.version);
      }
    }
  }

  private async findActive(name: string): Promise<PromptVersion | undefined> {
    const [row] = await this.db
      .select()
      .from(promptVersions)
      .where(and(eq(promptVersions.name, name), eq(promptVersions.isActive, true)));
    return row;
  }

  async getActive(name: string): Promise<PromptVersion> {
    const row = await this.findActive(name);
    if (!row) throw new NotFoundException(`No active version for prompt ${name}`);
    return row;
  }

  async get(name: string, version: number): Promise<PromptVersion> {
    const [row] = await this.db
      .select()
      .from(promptVersions)
      .where(and(eq(promptVersions.name, name), eq(promptVersions.version, version)));
    if (!row) throw new NotFoundException(`Prompt ${name}@v${version} not found`);
    return row;
  }

  list(name: string): Promise<PromptVersion[]> {
    return this.db
      .select()
      .from(promptVersions)
      .where(eq(promptVersions.name, name))
      .orderBy(desc(promptVersions.version));
  }

  async activate(name: string, version: number): Promise<void> {
    await this.get(name, version);
    await this.db.transaction(async (tx) => {
      await tx.update(promptVersions).set({ isActive: false }).where(eq(promptVersions.name, name));
      await tx
        .update(promptVersions)
        .set({ isActive: true })
        .where(and(eq(promptVersions.name, name), eq(promptVersions.version, version)));
    });
  }
}
