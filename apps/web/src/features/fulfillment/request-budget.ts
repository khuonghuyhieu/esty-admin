// Legacy BP, supplier files and history share the same two database slots.
// Limit individual requests, not composite loads that themselves need a slot.
const waiting = new Set<() => void>();
let available = 2;

export async function scheduledRequest<T>(signal: AbortSignal, perform: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  if (available) available--;
  else {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    function grant() {
      waiting.delete(grant);
      signal.removeEventListener("abort", cancel);
      resolve();
    }
    function cancel() {
      waiting.delete(grant);
      reject(signal.reason);
    }
    waiting.add(grant);
    signal.addEventListener("abort", cancel, { once: true });
    await promise;
  }
  try {
    signal.throwIfAborted();
    return await perform();
  } finally {
    const next = waiting.values().next().value;
    if (next) next();
    else available++;
  }
}
