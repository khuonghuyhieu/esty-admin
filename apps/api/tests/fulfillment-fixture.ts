export const bpVariants = [{ name: 'Color', value: 'Blue' }, { name: 'Size', value: 'M' }];
export const bpRules = [{ variants: bpVariants, sku: 'SYNTHETIC-BP-M-BLUE' }];
export const bpArtwork = [{ code: '01', url: 'https://assets.example.invalid/front-01.png' }];
export function bpReceipt(index = 0) {
  const receipt = String(9007199254740993n + BigInt(index));
  return { receipt_id: receipt, create_timestamp: 1700000000 + index, status: index % 2 ? 'canceled' : 'open',
    is_paid: false, is_shipped: index % 2 === 0, name: 'Synthetic Recipient', first_line: '123 Fixture Street',
    second_line: '', city: 'Boston', state: 'MA', zip: index === 0 ? null : '02108', country_iso: 'US',
    transactions: [0, 1].map(item => ({ receipt_id: receipt,
      transaction_id: String(9007199254741093n + BigInt(index * 2 + item)), title: 'Synthetic, "Blue" Shirt',
      quantity: 1, sku: 'Shirt-Collection_01-BP', listing_id: '9007199254742001', listing_image_id: '9007199254742002',
      shipping_method: 'standard', shipping_upgrade: null,
      variations: bpVariants.map(pair => ({ formatted_name: pair.name, formatted_value: pair.value, property_id: 1, value_id: 2 })) })) };
}
