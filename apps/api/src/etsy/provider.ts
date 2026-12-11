import { createHash, randomBytes } from 'node:crypto';
import type { EtsyConfig } from '../config/config.js';
import { EtsyFailure } from './credentials.js';
import { projectOrderItems } from './order-items.js';
import { ordersPage, projectOrders } from './orders.js';
import { ordersDiagnostic } from './orders-diagnostics.js';
import type { OrdersDiagnostic } from './orders-diagnostics.js';
import { projectShippingReceipt, projectShippingWindow, shippingCreatedSecond } from './shipping-check.js';
import type { components } from '../generated/api.js';

export const ETSY_READ_SCOPE = 'shops_r listings_r transactions_r';
const samplePaths = {
  listings: 'listings',
  orders: 'receipts',
  shipping_profiles: 'shipping-profiles',
  processing_profiles: 'readiness-state-definitions',
  transactions: 'transactions',
} as const;

type EtsySampleResource = keyof typeof samplePaths;

export function isEtsySampleResource(value: unknown): value is EtsySampleResource {
  return typeof value === 'string' && Object.hasOwn(samplePaths, value);
}

type EtsyScope = 'shops_r' | typeof ETSY_READ_SCOPE;

function matchesScope(value: unknown, expected: EtsyScope): boolean {
  if (typeof value !== 'string') return false;
  const scopes = value.split(' '), required = expected.split(' ');
  return scopes.length === required.length && new Set(scopes).size === scopes.length
    && required.every(scope => scopes.includes(scope));
}

export interface EtsyTokens {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  scope: EtsyScope;
  expiresAt: number;
}
export interface EtsyMetadata {
  etsyUserId: string;
  shopId: string;
  shopName: string;
  currencyCode: string;
}
export interface EtsyShopLookup {
  query: string;
  outcome: 'exact' | 'choose' | 'not_found' | 'incomplete';
  items: Array<{ shopId: string; shopName: string; shopUrl: string; match: 'exact' | 'candidate' }>;
  page: { offset: number; limit: 20; providerCount: string; complete: boolean; hasMore: boolean; nextOffset: number | null; truncated: boolean };
  ownershipVerified: false;
  observedAt: string;
}
export interface EtsyReadCheck {
  outcome: 'success' | 'provider_denied' | 'rate_limited' | 'unconfirmed' | 'not_attempted';
  providerStatus: number | null;
  retryAfterSeconds?: number;
}
export type EtsyFetch = (url: string, init: RequestInit) => Promise<Response>;

export function etsyId(value: unknown): string {
  if (typeof value === 'number' && Number.isSafeInteger(value)) value = String(value);
  if (typeof value !== 'string' || !/^[1-9]\d{0,18}$/.test(value) || BigInt(value) > 9223372036854775807n) {
    throw new EtsyFailure('invalid_request');
  }
  return value;
}

export class EtsyProvider {
  constructor(private readonly config: EtsyConfig, private readonly transport: EtsyFetch = fetch) {}

  async lookup(query: string, offset: number, signal: AbortSignal): Promise<EtsyShopLookup> {
    if (!/^[a-z0-9]{1,64}$/.test(query) || ![0, 20, 40, 60, 80].includes(offset)) throw new EtsyFailure('invalid_request');
    if (!/^[A-Za-z0-9_-]{1,256}$/.test(this.config.clientId) || !/^[A-Za-z0-9_-]{1,256}$/.test(this.config.sharedSecret)) {
      throw new EtsyFailure('configuration_unavailable');
    }
    const params = new URLSearchParams({ shop_name: query, limit: '20', offset: String(offset) });
    const response = await this.request(`/v3/application/shops?${params}`, { method: 'GET' }, 1500, signal, true);
    try {
      const count = typeof response.count === 'number' && Number.isSafeInteger(response.count) ? String(response.count) : response.count;
      if (typeof count !== 'string' || !/^(0|[1-9]\d{0,18})$/.test(count) || BigInt(count) > 9223372036854775807n
        || !Array.isArray(response.results) || response.results.length > 20 || BigInt(response.results.length) > BigInt(count)) throw new Error();
      const byId = new Map<string, EtsyShopLookup['items'][number]>();
      let exactMatches = 0;
      for (const row of response.results as unknown[]) {
        if (!row || typeof row !== 'object' || Array.isArray(row) || !('shop_id' in row) || !('shop_name' in row)
          || typeof row.shop_name !== 'string' || !/^[A-Za-z0-9]{1,64}$/.test(row.shop_name)) throw new Error();
        const shopId = etsyId(row.shop_id), shopName = row.shop_name, prior = byId.get(shopId);
        if (prior && prior.shopName !== shopName) throw new Error();
        if (!prior) {
          const match = shopName.toLowerCase() === query ? 'exact' : 'candidate';
          if (match === 'exact') exactMatches++;
          byId.set(shopId, { shopId, shopName, shopUrl: `https://www.etsy.com/shop/${shopName}`, match });
        }
      }
      const items = [...byId.values()];
      // Counts describe the original window, not its deduplicated projection.
      const complete = offset === 0 && BigInt(response.results.length) === BigInt(count);
      const hasMore = BigInt(offset + response.results.length) < BigInt(count), next = offset + 20;
      const outcome = complete && exactMatches === 1 ? 'exact'
        : items.length ? 'choose' : complete ? 'not_found' : 'incomplete';
      return { query, outcome, items,
        page: { offset, limit: 20, providerCount: count, complete, hasMore, nextOffset: hasMore && next < 100 ? next : null,
          truncated: hasMore && next >= 100 },
        ownershipVerified: false, observedAt: new Date().toISOString() };
    } catch { throw new EtsyFailure('upstream_unavailable'); }
  }

  authorization(): { state: string; verifier: string; url: string } {
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const query = new URLSearchParams({ response_type: 'code', client_id: this.config.clientId,
      redirect_uri: this.config.callbackUrl, scope: ETSY_READ_SCOPE, state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
    return { state, verifier, url: `https://www.etsy.com/oauth/connect?${query}` };
  }

  async exchange(code: string, verifier: string, signal: AbortSignal): Promise<EtsyTokens> {
    if (!/^[\x21-\x7e]{1,2048}$/.test(code) || !/^[A-Za-z0-9_-]{43}$/.test(verifier)) throw new EtsyFailure('invalid_request');
    return this.token({ grant_type: 'authorization_code', client_id: this.config.clientId,
      redirect_uri: this.config.callbackUrl, code, code_verifier: verifier }, ETSY_READ_SCOPE, signal);
  }

  async refresh(refreshToken: string, scope: EtsyTokens['scope'], signal: AbortSignal): Promise<EtsyTokens> {
    if (!/^[\x21-\x7e]{1,8192}$/.test(refreshToken) || (scope !== 'shops_r' && scope !== ETSY_READ_SCOPE)) {
      throw new EtsyFailure('configuration_unavailable');
    }
    return this.token({ grant_type: 'refresh_token', client_id: this.config.clientId, refresh_token: refreshToken }, scope, signal);
  }

  private async token(fields: Record<string, string>, scope: EtsyScope, signal: AbortSignal): Promise<EtsyTokens> {
    const requestedAt = Date.now();
    const received = await this.request('/v3/public/oauth/token', {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
      body: new URLSearchParams(fields).toString(),
    }, 3000, signal);
    if (typeof received.access_token !== 'string' || !/^[1-9]\d{0,18}\.[\x21-\x7e]+$/.test(received.access_token)
      || received.access_token.length > 8192 || typeof received.refresh_token !== 'string'
      || !/^[\x21-\x7e]{1,8192}$/.test(received.refresh_token)
      || received.token_type !== 'Bearer' || !matchesScope(received.scope, scope)
      || !Number.isInteger(received.expires_in) || Number(received.expires_in) < 1 || Number(received.expires_in) > 3600) {
      throw new EtsyFailure('outcome_unknown');
    }
    etsyId(received.access_token.split('.')[0]);
    return { accessToken: received.access_token, refreshToken: received.refresh_token, tokenType: 'Bearer',
      scope, expiresAt: requestedAt + Number(received.expires_in) * 1000 };
  }

  async metadata(tokens: EtsyTokens, expectedShopId: string, expectedUserId: string | null, signal: AbortSignal): Promise<EtsyMetadata> {
    const headers = { Authorization: `Bearer ${tokens.accessToken}` };
    const me = await this.request('/v3/application/users/me', { headers }, 1500, signal);
    try {
      const etsyUserId = etsyId(me.user_id), shopId = etsyId(me.shop_id);
      if (shopId !== expectedShopId || (expectedUserId !== null && etsyUserId !== expectedUserId)
        || etsyUserId !== tokens.accessToken.split('.')[0]) throw new Error();
      const shop = await this.request(`/v3/application/shops/${shopId}`, { headers }, 1500, signal);
      if (etsyId(shop.shop_id) !== shopId || etsyId(shop.user_id) !== etsyUserId
        || typeof shop.shop_name !== 'string' || !shop.shop_name.trim() || [...shop.shop_name].length > 256
        || typeof shop.currency_code !== 'string' || !/^[A-Z]{3}$/.test(shop.currency_code)) throw new Error();
      return { etsyUserId, shopId, shopName: shop.shop_name, currencyCode: shop.currency_code };
    } catch (error) {
      if (error instanceof EtsyFailure && error.code !== 'invalid_request') throw error;
      throw new EtsyFailure('reconnect_required');
    }
  }

  async verifyRead(tokens: EtsyTokens, shopId: string, operation: 'listings' | 'receipts', signal: AbortSignal): Promise<EtsyReadCheck> {
    if (tokens.scope !== ETSY_READ_SCOPE) throw new EtsyFailure('reconnect_required');
    const boundShop = etsyId(shopId);
    let providerStatus: number | null = null;
    try {
      const result = await this.request(`/v3/application/shops/${boundShop}/${operation}?limit=1`,
        { method: 'GET', headers: { Authorization: `Bearer ${tokens.accessToken}` } }, 1500, signal, false,
        status => { providerStatus = status; });
      const count = result.count;
      if (providerStatus !== 200 || !Number.isSafeInteger(count) || Number(count) < 0
        || !Array.isArray(result.results) || result.results.length > 1 || result.results.length > Number(count)
        || result.results.some(row => !row || typeof row !== 'object' || Array.isArray(row))
        || (Number(count) > 0 && result.results.length === 0)) throw new Error();
      return { outcome: 'success', providerStatus };
    } catch (error) {
      if (error instanceof EtsyFailure && error.code === 'upstream_rate_limited') {
        return { outcome: 'rate_limited', providerStatus, retryAfterSeconds: error.retryAfterSeconds };
      }
      return { outcome: providerStatus === 401 || providerStatus === 403 ? 'provider_denied' : 'unconfirmed', providerStatus };
    }
  }

  async readSample(tokens: EtsyTokens, shopId: string, resource: EtsySampleResource, limit: number, signal: AbortSignal) {
    if (tokens.scope !== ETSY_READ_SCOPE) throw new EtsyFailure('reconnect_required');
    if (!Number.isInteger(limit) || limit < 1 || limit > 5) throw new EtsyFailure('invalid_request');
    const query = resource === 'shipping_profiles' ? '' : `?limit=${limit}`;
    const result = await this.request(`/v3/application/shops/${etsyId(shopId)}/${samplePaths[resource]}${query}`,
      { method: 'GET', headers: { Authorization: `Bearer ${tokens.accessToken}` } }, 1500, signal);
    const count = result.count;
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0 || !Array.isArray(result.results)
      || (resource !== 'shipping_profiles' && result.results.length > limit) || result.results.length > count || (count > 0 && result.results.length === 0)) {
      throw new EtsyFailure('upstream_unavailable');
    }
    const text = (value: unknown, max: number) => typeof value === 'string' && value.length <= max ? value : null;
    const flag = (value: unknown) => typeof value === 'boolean' ? value : null;
    const nonnegativeInteger = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
    try {
      const results = result.results.slice(0, limit).map((row: unknown) => {
        if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error();
        const fields = row as Record<string, unknown>;
        if (resource === 'listings') {
          return { listing_id: etsyId(fields.listing_id), title: text(fields.title, 512),
            state: text(fields.state, 64), quantity: nonnegativeInteger(fields.quantity) };
        }
        if (resource === 'shipping_profiles') {
          return { shipping_profile_id: etsyId(fields.shipping_profile_id), title: text(fields.title, 512),
            origin_country_iso: text(fields.origin_country_iso, 64) };
        }
        if (resource === 'processing_profiles') {
          return { readiness_state_id: etsyId(fields.readiness_state_id), readiness_state: text(fields.readiness_state, 64),
            min_processing_days: nonnegativeInteger(fields.min_processing_days), max_processing_days: nonnegativeInteger(fields.max_processing_days) };
        }
        if (resource === 'transactions') {
          return { transaction_id: etsyId(fields.transaction_id), receipt_id: etsyId(fields.receipt_id),
            title: text(fields.title, 512), quantity: nonnegativeInteger(fields.quantity) };
        }
        return { receipt_id: etsyId(fields.receipt_id), status: text(fields.status, 64),
          is_paid: flag(fields.is_paid), is_shipped: flag(fields.is_shipped) };
      });
      return { count, results };
    } catch {
      throw new EtsyFailure('upstream_unavailable');
    }
  }

  async orderItems(tokens: EtsyTokens, shopId: string, receiptId: string, signal: AbortSignal) {
    if (tokens.scope !== ETSY_READ_SCOPE) throw new EtsyFailure('reconnect_required');
    const boundReceipt = etsyId(receiptId);
    const result = await this.request(`/v3/application/shops/${etsyId(shopId)}/receipts/${boundReceipt}/transactions`,
      { method: 'GET', headers: { Authorization: `Bearer ${tokens.accessToken}` } }, 1500, signal);
    return projectOrderItems(result, boundReceipt);
  }

  async shippingReceipt(tokens: EtsyTokens, shopId: string, receiptId: string, signal: AbortSignal):
    Promise<{ source: components['schemas']['EtsyShippingSource']; second: string | null }> {
    if (tokens.scope !== ETSY_READ_SCOPE) throw new EtsyFailure('reconnect_required');
    const boundReceipt = etsyId(receiptId);
    let status: number | undefined;
    try {
      const result = await this.request(`/v3/application/shops/${etsyId(shopId)}/receipts/${boundReceipt}`,
        { method: 'GET', cache: 'no-store', headers: { Authorization: `Bearer ${tokens.accessToken}` } },
        1500, signal, false, value => { status = value; });
      if (status !== 200) throw new EtsyFailure('upstream_unavailable');
      return { source: { outcome: 'found', receipt: projectShippingReceipt(result, boundReceipt) }, second: shippingCreatedSecond(result) };
    } catch (error) {
      if (!signal.aborted && status === 404) return { source: { outcome: 'not_found' }, second: null };
      throw error;
    }
  }

  async shippingWindow(tokens: EtsyTokens, shopId: string, receiptId: string, second: string, signal: AbortSignal) {
    if (tokens.scope !== ETSY_READ_SCOPE) throw new EtsyFailure('reconnect_required');
    if (shippingCreatedSecond({ create_timestamp: second }) !== second) throw new EtsyFailure('invalid_request');
    const query = new URLSearchParams({ min_created: second, max_created: second, limit: '5', offset: '0',
      sort_on: 'receipt_id', sort_order: 'asc' });
    const result = await this.request(`/v3/application/shops/${etsyId(shopId)}/receipts?${query}`,
      { method: 'GET', cache: 'no-store', headers: { Authorization: `Bearer ${tokens.accessToken}` } }, 1500, signal);
    return projectShippingWindow(result, etsyId(receiptId), second);
  }

  async ordersWithItems(tokens: EtsyTokens, shopId: string, input: Record<string, unknown>, signal: AbortSignal, pickerDetails = false, newest = false) {
    if (tokens.scope !== ETSY_READ_SCOPE) throw new EtsyFailure('reconnect_required');
    const page = ordersPage(input);
    const query = new URLSearchParams({ limit: String(page.limit), offset: page.offset, max_created: page.maxCreated,
      sort_on: newest ? 'created' : 'receipt_id', sort_order: newest ? 'desc' : 'asc' });
    const result = await this.request(`/v3/application/shops/${etsyId(shopId)}/receipts?${query}`,
      { method: 'GET', headers: { Authorization: `Bearer ${tokens.accessToken}` } }, 1500, signal, false, undefined, ordersDiagnostic.getStore());
    return projectOrders(result, page, pickerDetails, newest);
  }

  async fulfillmentPickerImages(tokens: EtsyTokens, pairs: ReadonlyArray<{ listingId: string; imageId: string }>,
    signal: AbortSignal): Promise<Record<string, string | null>> {
    if (tokens.scope !== ETSY_READ_SCOPE) throw new EtsyFailure('reconnect_required');
    const listingIds = [...new Set(pairs.map(pair => etsyId(pair.listingId)))];
    // No partial-page bias or request fan-out above Etsy's one-batch bound.
    if (!listingIds.length || listingIds.length > 100) return {};
    const wanted = new Set(pairs.map(pair => `${pair.listingId}/${etsyId(pair.imageId)}`));
    const query = new URLSearchParams({ listing_ids: listingIds.join(','), includes: 'Images' });
    const result = await this.request(`/v3/application/listings/batch?${query}`,
      { method: 'GET', headers: { Authorization: `Bearer ${tokens.accessToken}` } }, 1500, signal,
      false, undefined, undefined, 1024 * 1024);
    const images: Record<string, string | null> = {};
    if (!Array.isArray(result.results)) return images;
    for (const row of result.results) {
      if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
      let listingId: string;
      try { listingId = etsyId(row.listing_id); } catch { continue; }
      if (!listingIds.includes(listingId) || !Array.isArray(row.images)) continue;
      for (const image of row.images) {
        if (!image || typeof image !== 'object' || Array.isArray(image)) continue;
        let imageId: string;
        try {
          imageId = etsyId(image.listing_image_id);
          if (Object.hasOwn(image, 'listing_id') && etsyId(image.listing_id) !== listingId) continue;
        } catch { continue; }
        const key = `${listingId}/${imageId}`;
        if (!wanted.has(key)) continue;
        // Ambiguous duplicate identity is unavailable, never an arbitrary first image.
        if (Object.hasOwn(images, key)) { images[key] = null; continue; }
        images[key] = null;
        for (const value of [image.url_170x135, image.url_fullxfull]) {
          if (typeof value !== 'string' || !value.isWellFormed() || value.length > 2048) continue;
          try {
            const url = new URL(value);
            if (url.protocol === 'https:' && !url.username && !url.password && !url.hash && url.href.length <= 2048) {
              images[key] = url.href; break;
            }
          } catch { /* An invalid optional image never discards its purchased item. */ }
        }
      }
    }
    return images;
  }

  async fulfillmentReceipt(tokens: EtsyTokens, shopId: string, receiptId: string, signal: AbortSignal) {
    if (tokens.scope !== ETSY_READ_SCOPE) throw new EtsyFailure('reconnect_required');
    return this.request(`/v3/application/shops/${etsyId(shopId)}/receipts/${etsyId(receiptId)}`,
      { method:'GET', headers:{ Authorization:`Bearer ${tokens.accessToken}` } },1500,signal,false,undefined,ordersDiagnostic.getStore());
  }

  async fulfillmentImage(tokens: EtsyTokens, listingId: string, imageId: string, signal: AbortSignal): Promise<string> {
    if (tokens.scope !== ETSY_READ_SCOPE) throw new EtsyFailure('reconnect_required');
    let result: Record<string,unknown>;
    try {
      result = await this.request(`/v3/application/listings/${etsyId(listingId)}/images/${etsyId(imageId)}`,
        { method:'GET', headers:{ Authorization:`Bearer ${tokens.accessToken}` } },1500,signal,false,undefined,ordersDiagnostic.getStore());
    } catch (error) {
      // Optional transport failure leaves Q for review; identity validation below stays mandatory.
      if (!signal.aborted && error instanceof EtsyFailure && error.code === 'upstream_unavailable') return '';
      throw error;
    }
    try {
      const diagnostic = ordersDiagnostic.getStore();
      diagnostic?.enter('image_identity','invalid_value','listing_image_id');
      if (etsyId(result.listing_image_id) !== imageId) throw new Error();
      diagnostic?.enter('image_identity','invalid_value','listing_id');
      if (result.listing_id !== undefined && etsyId(result.listing_id) !== listingId) throw new Error();
    } catch { throw new EtsyFailure('upstream_unavailable'); }
    const value = result.url_fullxfull;
    if (typeof value !== 'string' || value.length > 2048) return '';
    try {
      const url = new URL(value);
      return url.protocol === 'https:' && !url.username && !url.password && !url.hash ? value : '';
    } catch { return ''; }
  }

  private async request(path: string, init: RequestInit, timeout: number, parent: AbortSignal, appKeyOnly = false,
    observedStatus?: (status: number) => void, diagnostic?: OrdersDiagnostic, maximumBytes = 65536): Promise<Record<string, unknown>> {
    const deadline = AbortSignal.timeout(timeout), signal = AbortSignal.any([parent, deadline]);
    diagnostic?.enter('provider', 'transport');
    try {
      signal.throwIfAborted();
      const headers = new Headers(init.headers);
      headers.set('x-api-key', `${this.config.clientId}:${this.config.sharedSecret}`);
      headers.set('Accept', 'application/json');
      const response = await this.transport(`https://api.etsy.com${path}`, { ...init, headers, redirect: 'error', signal });
      observedStatus?.(response.status);
      diagnostic?.status(response.status);
      if (!response.ok) {
        diagnostic?.reject('http_status');
        await response.body?.cancel();
        if (response.status === 429) {
          const raw = response.headers.get('retry-after') ?? '';
          const retry = /^\d{1,10}$/.test(raw) ? Math.max(1, Math.min(86400, Number(raw))) : 60;
          throw new EtsyFailure('upstream_rate_limited', retry);
        }
        if (appKeyOnly) {
          if (response.status === 401 || response.status === 403) throw new EtsyFailure('configuration_unavailable');
        } else if (response.status === 400 || response.status === 401 || response.status === 403) throw new EtsyFailure('reconnect_required');
        throw new EtsyFailure('upstream_unavailable');
      }
      diagnostic?.reject('body_missing');
      if (!response.body) throw new Error();
      const reader = response.body.getReader();
      diagnostic?.reject('body_read');
      const abort = (): void => { void reader.cancel().catch(() => {}); };
      signal.addEventListener('abort', abort, { once: true });
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          signal.throwIfAborted();
          const { value, done } = await reader.read();
          signal.throwIfAborted();
          if (done) break;
          size += value.byteLength;
          if (size > maximumBytes) {
            diagnostic?.reject('body_oversize');
            throw new Error();
          }
          chunks.push(value);
        }
      } finally {
        signal.removeEventListener('abort', abort);
        await reader.cancel().catch(() => {});
      }
      diagnostic?.reject('json_decode');
      const text = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
      const parsed: unknown = JSON.parse(text, (_key: string, value: unknown, context?: { source: string }) => {
        if (typeof value === 'number' && !Number.isSafeInteger(value) && context && /^-?\d+$/.test(context.source)
          && _key !== 'buyer_coupon' && _key !== 'shop_coupon') return context.source;
        return value;
      });
      diagnostic?.reject('json_shape');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      return parsed as Record<string, unknown>;
    } catch (error) {
      if (parent.aborted) diagnostic?.reject('cancelled');
      else if (deadline.aborted) diagnostic?.reject('timeout');
      if (error instanceof EtsyFailure) throw error;
      throw new EtsyFailure('upstream_unavailable');
    }
  }
}
