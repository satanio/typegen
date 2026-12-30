// Type-level expectations for the OpenAPI 3.1 fixture; checked by `tsc` in openapi31.test.js.
import type * as s from '../.out-31/schemas'
import type { Operations } from '../.out-31/endpoints'

declare const id: s.Order['id']
export const fine: s.Order = {
  id,
  kind: 'order',
  note: null,
  customer: { name: 'x' },
  position: [1, 2],
  tags: [],
  quantity: 3,
}
// @ts-expect-error const is a literal type
export const badKind: s.Order['kind'] = 'invoice'
// @ts-expect-error a tuple has a fixed length
export const badPosition: s.Order['position'] = [1, 2, 3]
// @ts-expect-error a plain string is not a branded ID
export const plainId: s.Order['id'] = 'abc'
export const upload: Operations['uploadAttachment']['request'] = new Blob()
