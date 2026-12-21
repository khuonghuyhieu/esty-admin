import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { uuidPattern } from '../app-foundation/application/validation.js';

export function fulfillmentIngress(request: IncomingMessage & {body?:unknown}, response: ServerResponse, next: () => void): void {
  if (!/^\/v1\/app\/fulfillment/i.test(request.url ?? '')) {next();return;}
  const fail = (oversized = false) => {
    response.statusCode = oversized ? 413 : 400; response.setHeader('Cache-Control','private, no-store');
    response.setHeader('Content-Type','application/json');
    response.end(JSON.stringify({code:oversized ? 'too_large' : 'invalid_request',requestId:randomUUID()}));
  };
  const raw = request.url ?? '', parts = raw.split('?'), params = new URLSearchParams(parts[1] ?? ''), keys = [...params.keys()];
  if (parts.length > 2 || /%(?![a-f0-9]{2})/i.test(raw) || Buffer.byteLength(raw)>4096 || new Set(keys).size !== keys.length
    || !/^\/v1\/app\/fulfillment\/[a-z0-9/-]+$/.test(parts[0] ?? '')
    || (request.method !== 'GET' && keys.length)) {fail();return;}
  if (/^\/v1\/app\/fulfillment\/suppliers\/bp\/layout\/?$/.test(parts[0]!) && request.method !== 'GET') {fail();return;}
  const path = parts[0]!.slice('/v1/app/fulfillment/'.length);
  const catalog = /^(product-types|design-catalogs|design-assets)(\/|$)/.test(path);
  if (path === 'design-catalogs/import') {
    if (request.method !== 'POST' || parts.length !== 1) {fail();return;}
  } else if (catalog) {
    const valid = request.method === 'GET'
      ? /^(product-types(\/policy)?|design-assets|design-catalogs(\/[a-f0-9-]+\/designs)?)$/.test(path)
      : request.method === 'PUT' && parts.length === 1 && /^(product-types\/[a-f0-9-]+|design-catalogs\/[a-f0-9-]+(\/designs\/[a-f0-9-]+)?)$/.test(path);
    const allowed = path.startsWith('product-types') ? ['cursor','limit']
      : path === 'design-assets' ? ['cursor','limit','revision'] : ['cursor','limit','status','q'];
    const segments = path.split('/');
    if (!valid || (segments[1] && segments[1] !== 'policy' && !uuidPattern.test(segments[1]))
      || (segments[3] && !uuidPattern.test(segments[3])) || keys.some(key => !allowed.includes(key))) {fail();return;}
  }
  const setup = /^(directory|versions|templates|template-drafts)(\/|$)/.test(path);
  if (setup) {
    const valid = request.method === 'GET' ? /^(directory|versions\/[a-f0-9-]+)$/.test(path)
      : request.method === 'PUT' ? /^(directory\/[a-f0-9-]+(\/shops\/\d+|\/templates\/[a-f0-9-]+(\/version)?)?|templates\/[a-f0-9-]+\/draft)$/.test(path)
      : request.method === 'POST' && /^(templates\/example|template-drafts\/[a-f0-9-]+\/(test|publish))$/.test(path);
    if (!valid || (parts.length > 1 && path !== 'directory') || keys.some(key => !['shopId','cursor','limit','view'].includes(key))) {fail();return;}
  }
  const orders = /^(runs|operation-keys|operations|outputs)(\/|$)/.test(path);
  if (orders) {
    const listing = path === 'operations' || path === 'outputs';
    const valid = request.method === 'GET' ? listing || /^(runs|operations|outputs)\/[a-f0-9-]+$|^outputs\/[a-f0-9-]+\/file$/.test(path)
      : request.method === 'PATCH' ? /^runs\/[a-f0-9-]+$/.test(path)
      : request.method === 'POST' && /^(runs|runs\/[a-f0-9-]+\/preview|operation-keys|operations|operations\/[a-f0-9-]+\/(close-unseen|groups\/[a-z0-9][a-z0-9-]{0,63}\/close))$/.test(path);
    if (!valid || (parts.length > 1 && (!listing || request.method !== 'GET'))
      || keys.some(key => !['shopId','cursor','limit'].includes(key))) {fail();return;}
  }
  if (keys.length && !orders && !catalog && !['directory','etsy/orders','batches','suppliers/bp/catalog'].includes(path)) {fail();return;}
  if (!['POST','PUT','PATCH'].includes(request.method ?? '')) {
    if (request.headers['transfer-encoding'] || (request.headers['content-length'] && request.headers['content-length']!=='0')) {fail();return;}
    next();return;
  }
  const maximum = parts[0] === '/v1/app/fulfillment/suppliers/bp/catalog-imports' ? 2*1024*1024 : 512*1024;
  if ((setup || orders || catalog) && Number(request.headers['content-length']) > maximum) {fail(true);return;}
  if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(request.headers['content-type'] ?? '')
    || (request.headers['content-length'] !== undefined && (!/^\d+$/.test(request.headers['content-length']) || Number(request.headers['content-length'])>maximum))) {fail();return;}
  const chunks:Buffer[]=[], deadline=setTimeout(()=>request.destroy(),8000);
  const cleanup = () => {clearTimeout(deadline);response.removeListener('finish',cleanup);response.removeListener('close',cleanup);};
  response.once('finish',cleanup);response.once('close',cleanup);
  void (async()=>{
    try {
      let size=0;
      for await (const chunk of request.iterator({destroyOnReturn:false})) {
        size += Buffer.byteLength(chunk);
        if (size > maximum) { request.resume(); fail(setup || orders || catalog); return; }
        chunks.push(chunk);
      }
      request.body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))) as unknown;
      next();
    } catch {if(!response.destroyed)fail();}
  })();
}
