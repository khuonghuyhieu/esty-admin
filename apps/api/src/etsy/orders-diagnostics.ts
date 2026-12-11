import { AsyncLocalStorage } from 'node:async_hooks';

type Stage = 'input' | 'read_grant' | 'provider' | 'pagination' | 'receipt' | 'transaction' | 'final_authority' | 'cooldown'
  | 'receipt_shape' | 'receipt_identity' | 'receipt_address' | 'image_identity';
type Reason = 'unexpected' | 'transport' | 'timeout' | 'cancelled' | 'http_status' | 'body_missing' | 'body_read'
  | 'body_oversize' | 'json_decode' | 'json_shape' | 'invalid_value' | 'missing_field' | 'object_required'
  | 'array_required' | 'count_mismatch' | 'offset_exceeds_count' | 'not_ascending' | 'after_cutoff'
  | 'timestamp_conflict' | 'receipt_mismatch' | 'duplicate_transaction';
export interface OrdersDiagnosticSnapshot {
  stage: Stage; reason: Reason; field?: string; providerStatus?: number;
}
const fields = new Set([
  'count', 'results', 'receipt_id', 'create_timestamp', 'created_timestamp', 'transactions', 'status', 'is_paid', 'is_shipped',
  'transaction_id', 'title', 'description', 'seller_user_id', 'buyer_user_id', 'paid_timestamp', 'shipped_timestamp',
  'quantity', 'listing_image_id', 'is_digital', 'file_data', 'listing_id', 'transaction_type', 'product_id', 'sku',
  'price', 'shipping_cost', 'variations', 'product_data', 'shipping_profile_id', 'min_processing_days', 'max_processing_days',
  'shipping_method', 'shipping_upgrade', 'expected_ship_date', 'buyer_coupon', 'shop_coupon', 'amount', 'divisor',
  'currency_code', 'property_id', 'value_id', 'formatted_name', 'formatted_value', 'question_id', 'mime_type',
  'property_name', 'scale_id', 'scale_name', 'value_ids', 'values',
  'shop_id', 'name', 'first_line', 'second_line', 'city', 'state', 'zip', 'country_iso',
]);

export const ordersDiagnostic = new AsyncLocalStorage<OrdersDiagnostic>();

export class OrdersDiagnostic {
  private stage: Stage = 'input';
  private reason: Reason = 'unexpected';
  private field: string | undefined;
  private providerStatus: number | undefined;
  private finished = false;

  constructor(private readonly requestId: string) {}

  enter(stage: Stage, reason: Reason = 'unexpected', field?: string): void {
    this.stage = stage;
    this.reason = reason;
    this.field = field !== undefined && fields.has(field) ? field : undefined;
  }

  reject(reason: Reason): void { this.reason = reason; }

  currentField(): string | undefined { return this.field; }

  status(status: number): void {
    this.providerStatus = Number.isInteger(status) && status >= 100 && status <= 599 ? status : undefined;
  }

  snapshot(): OrdersDiagnosticSnapshot {
    return { stage: this.stage, reason: this.reason, field: this.field, providerStatus: this.providerStatus };
  }

  finish(): void {
    if (this.finished) return;
    this.finished = true;
    try {
      console.info(JSON.stringify({ event: 'etsy_orders_with_items_failure',
        requestId: /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(this.requestId) ? this.requestId : undefined,
        stage: this.stage, reason: this.reason, field: this.field, providerStatus: this.providerStatus }));
    } catch { /* Private diagnostic output must not change the public failure. */ }
  }
}

export function diagnoseOrders<T>(requestId: string, operation: () => Promise<T>): Promise<T> {
  const diagnostic = new OrdersDiagnostic(requestId);
  return ordersDiagnostic.run(diagnostic, async () => {
    try { return await operation(); }
    catch (error) { diagnostic.finish(); throw error; }
  });
}
