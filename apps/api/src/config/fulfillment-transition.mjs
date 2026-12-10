// One reviewed transition, not permission for an arbitrary additive migration.
export const fulfillmentTransition = Object.freeze({
  compatibility: 'fulfillment-5-to-6',
  mode: 'fulfillment-schema-bridge',
  beforeDigest: '0ed318b24125f9355a013da3303bd0c3cc95b78b82d072c59d732dc5b63b0dd1',
  targetDigest: 'c17bf1adeea6a77cfd8f9d91d098824e5877a441d6967fffc98ee3a67dd57c7c',
  migration: Object.freeze({
    name: '1796860800000-burgerprints-fulfillment',
    sha256: 'ab4dc2813f80dc35b95a8dd804d3d496460ceae551f5eec3580fcfbee1a88fd7',
  }),
});
