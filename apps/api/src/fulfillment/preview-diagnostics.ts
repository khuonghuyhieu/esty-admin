import { AsyncLocalStorage } from 'node:async_hooks';
import { AppError } from '../app-foundation/application/errors.js';
import { OrdersDiagnostic, ordersDiagnostic, type OrdersDiagnosticSnapshot } from '../etsy/orders-diagnostics.js';

type Snapshot = Omit<OrdersDiagnosticSnapshot,'stage'> & {
  stage: OrdersDiagnosticSnapshot['stage'] | 'receipt_transport' | 'image_transport' | 'preview';
};
const previewFailures = new AsyncLocalStorage<WeakMap<Error,Snapshot>>();

export function diagnosePreview<T>(requestId: string, operation: () => Promise<T>): Promise<T> {
  return previewFailures.run(new WeakMap(),async () => {
    try { return await operation(); }
    catch (error) {
      if (error instanceof AppError && error.code === 'upstream_unavailable') {
        const snapshot = previewFailures.getStore()!.get(error) ?? {stage:'preview',reason:'unexpected'};
        try {
          console.info(JSON.stringify({event:'fulfillment_preview_failure',
            requestId:/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId) ? requestId : undefined,
            ...snapshot}));
        } catch { /* Diagnostic delivery must not alter the original API failure. */ }
      }
      throw error;
    }
  });
}

export function capturePreviewSource<T>(source: 'receipt' | 'image', operation: () => Promise<T>): Promise<T> {
  const failures = previewFailures.getStore();
  if (!failures) return operation();
  // Each concurrent receipt/image owns its mutable projection cursor. Only the
  // snapshot attached to the error propagated by Promise.all is emitted.
  const diagnostic = new OrdersDiagnostic('');
  return ordersDiagnostic.run(diagnostic,async () => {
    try { return await operation(); }
    catch (error) {
      if (error instanceof AppError && error.code === 'upstream_unavailable' && !failures.has(error)) {
        const snapshot = diagnostic.snapshot();
        failures.set(error,{...snapshot,stage:snapshot.stage === 'provider' ? `${source}_transport` : snapshot.stage});
      }
      throw error;
    }
  });
}
