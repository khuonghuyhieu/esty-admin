import 'reflect-metadata';
import { Module } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { ApiConfig } from './config/config.js';
import { PostgresProbe } from './connectivity/adapters/postgres.js';
import { expectedMigrations } from './generated/migrations.js';
import { attachPlatformLifecycle } from './platform/vercel.js';
import { ReadinessService } from './connectivity/application/readiness.js';
import { HealthController } from './connectivity/transport/health.controller.js';
import { previewAccess } from './platform/preview-access.js';
import { AppDatabase } from './app-foundation/adapters/postgres.js';
import { AuthVerifier } from './app-foundation/adapters/auth-verifier.js';
import { AuthAdmin } from './app-foundation/adapters/auth-admin.js';
import { AppService } from './app-foundation/application/service.js';
import { AppController } from './app-foundation/transport/controller.js';
import { AppAuthGuard } from './app-foundation/transport/auth-guard.js';
import { AppErrorFilter } from './app-foundation/transport/error-filter.js';
import { EtsyController } from './etsy/controller.js';
import { EtsyService } from './etsy/service.js';
import { EtsyProvider } from './etsy/provider.js';
import { etsyBodyLimit, etsyIngress } from './etsy/ingress.js';
import { FulfillmentModule } from './fulfillment/fulfillment.module.js';
import { fulfillmentIngress } from './fulfillment/ingress.js';

export function createApplicationModule(config: ApiConfig, requiredMigrations = expectedMigrations) {
  @Module({
    controllers: config.appFoundation ? [HealthController, AppController, ...(config.etsy ? [EtsyController] : [])] : [HealthController],
    exports: config.appFoundation && config.etsy ? [AppDatabase, AuthVerifier, AppAuthGuard, EtsyService] : [],
    providers: [
      { provide: PostgresProbe, useFactory: () => {
        const probe = new PostgresProbe(config.database, config.appFoundation ? expectedMigrations : requiredMigrations,
          config.runtime === 'local' ? 4 : 2, config.runtime === 'vercel', config.schemaMode);
        attachPlatformLifecycle(config.runtime, probe.pool);
        return probe;
      } },
      { provide: ReadinessService, inject: [PostgresProbe], useFactory: (database: PostgresProbe) => new ReadinessService(database) },
      ...(config.appFoundation ? [
        { provide: AppDatabase, inject: [PostgresProbe], useFactory: (probe: PostgresProbe) => new AppDatabase(probe.pool) },
        { provide: AuthVerifier, useFactory: () => new AuthVerifier(config.appFoundation!) },
        { provide: AuthAdmin, useFactory: () => new AuthAdmin(config.appFoundation!) },
        { provide: AppService, inject: [AppDatabase, AuthAdmin],
          useFactory: (database: AppDatabase, auth: AuthAdmin) => new AppService(config.appFoundation!, database, auth, config.schemaMode) },
        AppAuthGuard,
        ...(config.etsy ? [
          { provide: EtsyProvider, useFactory: () => new EtsyProvider(config.etsy!) },
          { provide: EtsyService, inject: [AppDatabase, EtsyProvider],
            useFactory: (database: AppDatabase, provider: EtsyProvider) => new EtsyService(config.appFoundation!.workspaceId, config.etsy!, database, provider) },
        ] : []),
      ] : []),
    ],
  })
  class FoundationModule {}
  if (!config.appFoundation || !config.etsy) return FoundationModule;
  @Module({ imports:[FoundationModule,FulfillmentModule.register(FoundationModule,config.appFoundation.workspaceId)] })
  class ApplicationModule {}
  return ApplicationModule;
}

export function configureApplication(app: INestApplication, config: ApiConfig): void {
  const access = config.runtime === 'vercel' || config.appFoundation || config.schemaMode === 'activation-bridge'
    ? previewAccess(config.previewAccessKey!, config.browserOrigin) : undefined;
  if (config.etsy && config.appFoundation) app.use(etsyIngress(config.etsy, app.get(EtsyService), access!));
  if (access) app.use(access);
  if (config.etsy && config.appFoundation) app.use(etsyBodyLimit);
  if (config.etsy && config.appFoundation) app.use(fulfillmentIngress);
  const schemaProof = config.schemaMode === 'team-schema-bridge' || config.schemaMode === 'fulfillment-schema-bridge'
    || config.schemaMode === 'supplier-schema-bridge' || config.schemaMode === 'bp-reader-schema-bridge'
    || config.schemaMode === 'supplier-schema-7-to-9-bridge';
  if (config.activationConfigDigest || schemaProof) {
    app.use((request: IncomingMessage, response: ServerResponse, next: () => void) => {
      if (request.url === '/health/live' || request.url === '/health/ready') {
        if (config.activationConfigDigest) response.setHeader('X-Activation-Config-Digest', config.activationConfigDigest);
        if (schemaProof) {
          response.setHeader('X-App-Schema-Mode', config.schemaMode);
        }
        if (config.accountProvisioning) {
          response.setHeader('X-App-Account-Provisioning', config.accountProvisioning);
          response.setHeader('Cache-Control', 'private, no-store');
        }
      }
      next();
    });
  }
  if (config.appFoundation) app.useGlobalFilters(new AppErrorFilter());
  app.enableCors({ origin: config.browserOrigin, methods: ['GET'], credentials: false });
}
