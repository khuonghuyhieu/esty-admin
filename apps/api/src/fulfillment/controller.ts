import { Body, Controller, Get, Put, Patch, Post, Param, Query, Req, Res, UseGuards, HttpCode } from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import { AppAuthGuard, requestContext, type AppRequest } from '../app-foundation/transport/auth-guard.js';
import { FulfillmentService } from './service.js';
import { exportDraft } from './export.js';
import { diagnosePreview } from './preview-diagnostics.js';
import { exportFile } from './file-export.js';
import { bpLayout } from './layout.js';

@Controller('v1/app/fulfillment')
@UseGuards(AppAuthGuard)
export class FulfillmentController {
  constructor(private readonly service: FulfillmentService) {}
  @Get('suppliers/bp/layout')
  layout(@Req() req: AppRequest) {
    const {identity,signal} = requestContext(req);
    return this.service.repo.transaction(identity,signal,async () => bpLayout);
  }
  @Get('suppliers/bp/assignment')
  assignment(@Req() req: AppRequest) { const {identity,signal} = requestContext(req); return this.service.assignment(identity,signal); }
  @Put('suppliers/bp/assignment')
  setAssignment(@Req() req: AppRequest,@Body() body: unknown) { const {identity,signal} = requestContext(req); return this.service.setAssignment(identity,body,signal); }
  @Get('suppliers/bp/mappings')
  mappings(@Req() req: AppRequest) { const {identity,signal} = requestContext(req); return this.service.settings(identity,'mappings',signal); }
  @Put('suppliers/bp/mappings')
  setMappings(@Req() req: AppRequest,@Body() body: unknown) { const {identity,signal} = requestContext(req); return this.service.setSettings(identity,'mappings',body,signal); }
  @Get('suppliers/bp/artwork')
  artwork(@Req() req: AppRequest) { const {identity,signal} = requestContext(req); return this.service.settings(identity,'artwork',signal); }
  @Put('suppliers/bp/artwork')
  setArtwork(@Req() req: AppRequest,@Body() body: unknown) { const {identity,signal} = requestContext(req); return this.service.setSettings(identity,'artwork',body,signal); }
  @Post('suppliers/bp/mappings/preview') @HttpCode(200)
  mappingPreview(@Req() req: AppRequest,@Body() body: unknown) { const {identity,signal} = requestContext(req); return this.service.mappingPreview(identity,body,signal); }
  @Get('suppliers/bp/catalog')
  catalog(@Req() req: AppRequest,@Query() query: unknown) { const {identity,signal} = requestContext(req); return this.service.catalog(identity,query,signal); }
  @Post('suppliers/bp/catalog-imports') @HttpCode(200)
  importCatalog(@Req() req: AppRequest,@Body() body: unknown) { const {identity,signal} = requestContext(req); return this.service.importCatalog(identity,body,signal); }
  @Post('suppliers/bp/catalog-imports/:id/apply') @HttpCode(200)
  applyCatalog(@Req() req: AppRequest,@Param('id') id: string,@Body() body: unknown) { const {identity,signal} = requestContext(req); return this.service.applyCatalog(identity,id,body,signal); }
  @Get('etsy/orders')
  orders(@Req() req: AppRequest,@Query() query: unknown) { const {identity,signal} = requestContext(req); return this.service.orders(identity,query,signal); }
  @Post('drafts') @HttpCode(200)
  createDraft(@Req() req: AppRequest,@Body() body: unknown) { const {identity,signal} = requestContext(req); return this.service.drafts.create(identity,body,signal); }
  @Get('drafts/:id')
  draft(@Req() req: AppRequest,@Param('id') id: string) { const {identity,signal} = requestContext(req); return this.service.drafts.read(identity,id,signal); }
  @Patch('drafts/:id')
  updateDraft(@Req() req: AppRequest,@Param('id') id: string,@Body() body: unknown) { const {identity,signal} = requestContext(req); return this.service.drafts.update(identity,id,body,signal); }
  @Post('drafts/:id/preview') @HttpCode(200)
  preview(@Req() req: AppRequest,@Param('id') id: string,@Body() body: unknown) {
    const {identity,signal,requestId} = requestContext(req);
    return diagnosePreview(requestId,() => this.service.drafts.preview(identity,id,body,signal));
  }
  @Post('drafts/:id/export') @HttpCode(200)
  export(@Req() req: AppRequest,@Param('id') id: string,@Body() body: unknown) { const {identity,signal} = requestContext(req); return exportDraft(this.service.drafts,identity,id,body,signal); }
  @Post('file-exports') @HttpCode(200)
  exportFile(@Req() req: AppRequest,@Body() body: unknown) { const {identity,signal} = requestContext(req); return exportFile(this.service.repo,identity,body,signal); }
  @Get('batches')
  batches(@Req() req: AppRequest,@Query() query: unknown) { const {identity,signal} = requestContext(req); return this.service.history.list(identity,query,signal); }
  @Get('batches/:id')
  batch(@Req() req: AppRequest,@Param('id') id: string) { const {identity,signal} = requestContext(req); return this.service.history.detail(identity,id,signal); }
  @Get('batches/:id/file')
  async file(@Req() req: AppRequest,@Param('id') id: string,@Res() res: ServerResponse) {
    const {identity,signal} = requestContext(req), bytes = await this.service.history.file(identity,id,signal);
    res.setHeader('Content-Type','text/csv; charset=utf-8');
    res.setHeader('Content-Disposition',`attachment; filename="burgerprints-${id}.csv"`);
    res.setHeader('X-Content-Type-Options','nosniff'); res.end(bytes);
  }
}
