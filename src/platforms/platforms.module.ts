import { Module } from '@nestjs/common';
import { MetricsService } from '../common/metrics/metrics.service';
import { AppConfig } from '../config/app-config.service';
import { AD_PLATFORM_CLIENTS, AdPlatformClient } from './ad-platform.interface';
import { FacebookClient } from './facebook/facebook.client';
import { GoogleAdsClient } from './google-ads/google-ads.client';
import { MockAdPlatformClient } from './mock/mock.client';
import { PlatformRegistry } from './platform.registry';
import { TikTokClient } from './tiktok/tiktok.client';

function buildClients(config: AppConfig, metrics: MetricsService): AdPlatformClient[] {
  const httpOpts = { onRequest: metrics.recordExternalCall };
  const clients: AdPlatformClient[] = [new MockAdPlatformClient('mock', { failureRate: 0.15 })];

  if (config.get('USE_MOCK_PLATFORMS')) {
    return [
      ...clients,
      new MockAdPlatformClient('facebook', { failureRate: 0.1 }),
      new MockAdPlatformClient('google_ads', { failureRate: 0.1 }),
      new MockAdPlatformClient('tiktok', { failureRate: 0.1 }),
    ];
  }

  const fbToken = config.get('FACEBOOK_ACCESS_TOKEN');
  if (fbToken)
    clients.push(new FacebookClient(fbToken, config.get('FACEBOOK_API_VERSION'), httpOpts));

  const devToken = config.get('GOOGLE_ADS_DEVELOPER_TOKEN');
  const gadsToken = config.get('GOOGLE_ADS_ACCESS_TOKEN');
  if (devToken && gadsToken) {
    clients.push(
      new GoogleAdsClient(
        {
          developerToken: devToken,
          accessToken: gadsToken,
          loginCustomerId: config.get('GOOGLE_ADS_LOGIN_CUSTOMER_ID'),
        },
        config.get('GOOGLE_ADS_API_VERSION'),
        httpOpts,
      ),
    );
  }

  const ttToken = config.get('TIKTOK_ACCESS_TOKEN');
  if (ttToken) clients.push(new TikTokClient(ttToken, httpOpts));

  return clients;
}

@Module({
  providers: [
    { provide: AD_PLATFORM_CLIENTS, inject: [AppConfig, MetricsService], useFactory: buildClients },
    PlatformRegistry,
  ],
  exports: [PlatformRegistry],
})
export class PlatformsModule {}
