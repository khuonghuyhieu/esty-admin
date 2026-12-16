import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { ServerResponse } from 'node:http';
import { AppAuthGuard, requestContext, type AppRequest } from '../app-foundation/transport/auth-guard.js';
import { FulfillmentRepository } from './repository.js';
import { renderXlsx } from './render.js';
import { SupplierDirectory } from './supplier-directory.js';
import { SupplierManagement } from './supplier-management.js';
import { TemplateManagement } from './template-management.js';

function attachment(res: ServerResponse, sample: { contentType: string; filename: string; bytes: Buffer }) {
  res.setHeader('Content-Type',sample.contentType);
  res.setHeader('Content-Disposition',`attachment; filename="${sample.filename}"`);
  res.setHeader('Content-Length',sample.bytes.length);
  res.setHeader('X-Content-SHA256',createHash('sha256').update(sample.bytes).digest('hex'));
  res.setHeader('X-Content-Type-Options','nosniff');
  res.end(sample.bytes);
}

@Controller('v1/app/fulfillment')
@UseGuards(AppAuthGuard)
export class SupplierController {
  private readonly directory: SupplierDirectory;
  private readonly suppliers: SupplierManagement;
  private readonly templates: TemplateManagement;

  constructor(repo: FulfillmentRepository) {
    this.directory = new SupplierDirectory(repo);
    this.suppliers = new SupplierManagement(repo);
    this.templates = new TemplateManagement(repo,renderXlsx);
  }

  @Get('directory')
  list(@Req() req: AppRequest,@Query() query: unknown) {
    const {identity,signal} = requestContext(req);
    return this.directory.list(identity,query,signal);
  }

  @Get('versions/:id')
  version(@Req() req: AppRequest,@Param('id') id: string) {
    const {identity,signal} = requestContext(req);
    return this.directory.version(identity,id,signal);
  }

  @Put('directory/:supplierId')
  supplier(@Req() req: AppRequest,@Param('supplierId') id: string,@Body() body: unknown) {
    const {identity,signal} = requestContext(req);
    return this.suppliers.saveSupplier(identity,id,body,signal);
  }

  @Put('directory/:supplierId/shops/:shopId')
  assignment(@Req() req: AppRequest,@Param('supplierId') id: string,@Param('shopId') shop: string,@Body() body: unknown) {
    const {identity,signal} = requestContext(req);
    return this.suppliers.saveAssignment(identity,id,shop,body,signal);
  }

  @Put('directory/:supplierId/templates/:templateId')
  template(@Req() req: AppRequest,@Param('supplierId') id: string,@Param('templateId') template: string,@Body() body: unknown) {
    const {identity,signal} = requestContext(req);
    return this.suppliers.saveTemplate(identity,id,template,body,signal);
  }

  @Put('directory/:supplierId/templates/:templateId/version')
  saveVersion(@Req() req: AppRequest,@Param('supplierId') id: string,@Param('templateId') template: string,@Body() body: unknown) {
    const {identity,signal} = requestContext(req);
    return this.templates.saveVersion(identity,id,template,body,signal);
  }

  @Post('templates/example') @HttpCode(200)
  async example(@Req() req: AppRequest,@Body() body: unknown,@Res() res: ServerResponse) {
    const {identity,signal} = requestContext(req);
    attachment(res,await this.templates.downloadExample(identity,body,signal));
  }

  @Put('templates/:templateId/draft')
  draft(@Req() req: AppRequest,@Param('templateId') id: string,@Body() body: unknown) {
    const {identity,signal} = requestContext(req);
    return this.templates.saveDraft(identity,id,body,signal);
  }

  @Post('template-drafts/:id/test') @HttpCode(200)
  async test(@Req() req: AppRequest,@Param('id') id: string,@Body() body: unknown,@Res() res: ServerResponse) {
    const {identity,signal} = requestContext(req);
    const sample = await this.templates.testDraft(identity,id,body,signal);
    res.setHeader('X-Test-Receipt',sample.testReceipt);
    attachment(res,sample);
  }

  @Post('template-drafts/:id/publish') @HttpCode(200)
  publish(@Req() req: AppRequest,@Param('id') id: string,@Body() body: unknown) {
    const {identity,signal} = requestContext(req);
    return this.templates.publish(identity,id,body,signal);
  }
}
