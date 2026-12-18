import { Module, type DynamicModule, type Type } from '@nestjs/common';
import { AppDatabase } from '../app-foundation/adapters/postgres.js';
import { EtsyService } from '../etsy/service.js';
import { FulfillmentRepository } from './repository.js';
import { FulfillmentService } from './service.js';
import { FulfillmentController } from './controller.js';
import { SupplierController } from './supplier-controller.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';
import { ProductTypesController, ProductTypesService } from './product-types.js';
import { DesignCatalogController } from './design-catalog.js';

@Module({})
export class FulfillmentModule {
  static register(foundation: Type, workspaceId: string): DynamicModule {
    return { module:FulfillmentModule,imports:[foundation],controllers:[
      FulfillmentController,SupplierController,OrdersController,ProductTypesController,DesignCatalogController,
    ],providers:[
      OrdersService,ProductTypesService,
      {provide:FulfillmentRepository,inject:[AppDatabase],useFactory:(database:AppDatabase) => new FulfillmentRepository(workspaceId,database)},
      {provide:FulfillmentService,inject:[FulfillmentRepository,EtsyService],useFactory:(repo:FulfillmentRepository,etsy:EtsyService) => new FulfillmentService(repo,etsy)},
    ] };
  }
}
