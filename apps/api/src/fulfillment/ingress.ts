import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

export function fulfillmentIngress(request: IncomingMessage & {body?:unknown}, response: ServerResponse, next: () => void): void {
  if (!(request.url ?? '').startsWith('/v1/app/fulfillment')) {next();return;}
  const fail = () => {
    response.statusCode = 400; response.setHeader('Cache-Control','private, no-store');
    response.setHeader('Content-Type','application/json'); response.end(JSON.stringify({code:'invalid_request',requestId:randomUUID()}));
  };
  const raw = request.url ?? '', parts = raw.split('?'), params = new URLSearchParams(parts[1] ?? ''), keys = [...params.keys()];
  if (parts.length > 2 || /%(?![a-f0-9]{2})/i.test(raw) || Buffer.byteLength(raw)>4096 || new Set(keys).size !== keys.length
    || !/^\/v1\/app\/fulfillment\/[a-z0-9/-]+$/.test(parts[0] ?? '')
    || (request.method !== 'GET' && keys.length)) {fail();return;}
  if (/^\/v1\/app\/fulfillment\/suppliers\/bp\/layout\/?$/.test(parts[0]!) && request.method !== 'GET') {fail();return;}
  const queryPaths: Record<string,true> = {'/v1/app/fulfillment/etsy/orders':true,'/v1/app/fulfillment/batches':true,'/v1/app/fulfillment/suppliers/bp/catalog':true};
  if (keys.length && !Object.hasOwn(queryPaths,parts[0]!)) {fail();return;}
  if (!['POST','PUT','PATCH'].includes(request.method ?? '')) {
    if (request.headers['transfer-encoding'] || (request.headers['content-length'] && request.headers['content-length']!=='0')) {fail();return;}
    next();return;
  }
  const maximum = parts[0] === '/v1/app/fulfillment/suppliers/bp/catalog-imports' ? 2*1024*1024 : 512*1024;
  if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers['content-type'] ?? '')
    || (request.headers['content-length'] !== undefined && (!/^\d+$/.test(request.headers['content-length']) || Number(request.headers['content-length'])>maximum))) {fail();return;}
  const chunks:Buffer[]=[], deadline=setTimeout(()=>request.destroy(),8000);
  const cleanup = () => {clearTimeout(deadline);response.removeListener('finish',cleanup);response.removeListener('close',cleanup);};
  response.once('finish',cleanup);response.once('close',cleanup);
  void (async()=>{
    try {
      let size=0;
      for await(const chunk of request) {size+=Buffer.byteLength(chunk);if(size>maximum)throw new Error();chunks.push(Buffer.from(chunk));}
      request.body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))) as unknown;
      next();
    } catch {if(!response.destroyed)fail();}
  })();
}
