import { Inject, Injectable } from '@nestjs/common';
import type { Platform } from '../database/schema';
import { AD_PLATFORM_CLIENTS, AdPlatformClient } from './ad-platform.interface';

@Injectable()
export class PlatformRegistry {
  private readonly byPlatform: Map<Platform, AdPlatformClient>;

  constructor(@Inject(AD_PLATFORM_CLIENTS) clients: AdPlatformClient[]) {
    this.byPlatform = new Map(clients.map((c) => [c.platform, c]));
  }

  get(platform: Platform): AdPlatformClient {
    const client = this.byPlatform.get(platform);
    if (!client) throw new Error(`Ad platform "${platform}" is not configured`);
    return client;
  }
}
