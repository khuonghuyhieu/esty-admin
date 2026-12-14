// Frozen #60 wire format, independent of the serializer's headers and field map.
const header = 'Name,Email,Lineitem quantity,Lineitem name,Lineitem sku,Reference Sku,Shipping Name,Shipping Address1,Shipping Address2,Shipping City,Shipping Zip,Shipping Province,Shipping Country,Shipping Phone,Design front url,Design back url,Mockup front url,Mockup back url,Design left sleeve,Design right sleeve,Design front oversize,Design back oversize,Design neck,Design pouch pocket,Design hood,Design left hem,Design right hem,Design Yoke,Mockup left sleeve,Mockup right sleeve,Mockup front oversize,Mockup back oversize,Mockup neck,Mockup pouch pocket,Mockup hood,Mockup Left Hem,Mockup Right Hem,Mockup Yoke,Unit Amount,Currency,Shipping method,IOSS Number,Store name,Shipping label file,Reference item id,Production Service,Additional Services,Design Left Front Leg,Design Left Back Leg,Design Right Front Leg,Design Right Back Leg,Mockup Front Legs,Mockup Back Legs,Design Visor,Design Left Side,Design Right Side,Mockup Visor,Mockup Left Side,Mockup Right Side,Design Front Layer,Design Background Layer,Mockup Front Layer,Mockup Background Layer';
const prefix = '9007199254740993,,1,"Synthetic, ""Blue"" Shirt",SYNTHETIC-BP-M-BLUE,Shirt-Collection_01-BP,Synthetic Recipient,123 Fixture Street,,Boston,02108,MA,US,,https://assets.example.invalid/front-01.png,,https://assets.example.invalid/purchased.png';
export const bpGoldenCsv = Buffer.from([header, ...['9007199254741093', '9007199254741094'].map(id =>
  `${prefix}${','.repeat(24)}standard,,,,${id}${','.repeat(18)}`), ''].join('\r\n'));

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
