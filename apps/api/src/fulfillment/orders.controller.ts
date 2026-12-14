import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { ServerResponse } from 'node:http';
import { AppAuthGuard, requestContext, type AppRequest } from '../app-foundation/transport/auth-guard.js';
import { OrdersService } from './orders.service.js';

@Controller('v1/app/fulfillment')
@UseGuards(AppAuthGuard)
export class OrdersController {
  constructor(private readonly service: OrdersService) {}

  @Post('runs') @HttpCode(200)
  create(@Req() req: AppRequest, @Body() body: unknown) {
    return this.service.runs(requestContext(req)).create(body);
  }
  @Get('runs/:id')
  run(@Req() req: AppRequest, @Param('id') id: string) {
    return this.service.runs(requestContext(req)).read(id);
  }
  @Patch('runs/:id')
  update(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.service.runs(requestContext(req)).update(id, body);
  }
  @Post('runs/:id/preview') @HttpCode(200)
  async preview(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown,
    @Res({ passthrough: true }) res: ServerResponse) {
    const result = await this.service.runs(requestContext(req)).preview(id, body);
    if ('remaining' in result) res.statusCode = 202;
    return result;
  }
  @Post('operation-keys') @HttpCode(200)
  issue(@Req() req: AppRequest, @Body() body: unknown) {
    return this.service.issue(requestContext(req), body);
  }
  @Post('operations') @HttpCode(200)
  async confirm(@Req() req: AppRequest, @Body() body: unknown, @Res({ passthrough: true }) res: ServerResponse) {
    const result = await this.service.confirm(requestContext(req), body);
    res.statusCode = result.status;
    return result.body;
  }
  @Get('operations')
  operations(@Req() req: AppRequest, @Query() query: unknown) {
    return this.service.list(requestContext(req), query, 'operations');
  }
  @Get('operations/:id')
  receipt(@Req() req: AppRequest, @Param('id') id: string) {
    return this.service.operation(requestContext(req), id);
  }
  @Post('operations/:id/close-unseen') @HttpCode(200)
  closeUnseen(@Req() req: AppRequest, @Param('id') id: string, @Body() body: unknown) {
    return this.service.closeUnseen(requestContext(req), id, body);
  }
  @Post('operations/:id/groups/:groupId/close') @HttpCode(200)
  closeGroup(@Req() req: AppRequest, @Param('id') id: string, @Param('groupId') groupId: string, @Body() body: unknown) {
    return this.service.operation(requestContext(req), id, { groupId, body });
  }
  @Get('outputs')
  outputs(@Req() req: AppRequest, @Query() query: unknown) {
    return this.service.list(requestContext(req), query, 'outputs');
  }
  @Get('outputs/:id')
  detail(@Req() req: AppRequest, @Param('id') id: string) {
    return this.service.outputs(requestContext(req)).detail(id);
  }
  @Get('outputs/:id/file')
  async file(@Req() req: AppRequest, @Param('id') id: string, @Res() res: ServerResponse) {
    const file = await this.service.outputs(requestContext(req)).file(id);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.setHeader('Content-Length', file.size);
    res.setHeader('X-Content-SHA256', file.sha256);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(file.bytes);
  }
}
