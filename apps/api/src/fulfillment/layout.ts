import { bpHeaders } from '../generated/api.js';
import type { Schema } from './configuration.js';

const positions = {
  A: 1, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8, J: 10, K: 11, L: 12, M: 13, O: 15, Q: 17, AO: 41, AS: 45,
} satisfies Schema['FulfillmentBpLayout']['positions'];

export const bpLayout = Object.freeze({
  supplier: 'bp', version: 1, format: 'csv',
  headers: bpHeaders,
  positions: Object.freeze(positions),
} as const);
