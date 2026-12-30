// Type-level expectations for the generated client; checked by `tsc` in typegen.test.js.
import type * as s from '../.out-client/schemas'
import * as api from '../.out-client/endpoints'

declare const lineId: s.ProductionLine['id']
declare const machineId: s.Machine['id']

type Variables<F> = F extends (variables: infer V) => unknown ? V : never
type Equal<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false

const create = api.createProductionLineMutationOptions()
const update = api.updateProductionLineMutationOptions()
const remove = api.deleteProductionLineMutationOptions()

export const createKey: readonly ['createProductionLine'] = create.mutationKey
export const createVariables: Equal<
  Variables<typeof create.mutationFn>,
  { body: s.CreateProductionLineRequest }
> = true
export const createResult: Promise<s.CreateProductionLineResponse> = create.mutationFn({ body: { name: 'x' } })
export const updateResult: Promise<void> = update.mutationFn({ path: { id: lineId }, body: { name: 'x' } })
export const removeResult: Promise<void> = remove.mutationFn({ path: { id: lineId } })

// @ts-expect-error the body is typed: `name` is required
update.mutationFn({ path: { id: lineId }, body: {} })
// @ts-expect-error a plain string is not a branded path parameter
remove.mutationFn({ path: { id: 'abc' } })
// @ts-expect-error brands do not mix in path parameters either
remove.mutationFn({ path: { id: machineId } })

// Queries keep their own options; operations get exactly one of the two.
export const lineQuery: Promise<s.ProductionLine> = api
  .getProductionLineQueryOptions({ path: { id: lineId } })
  .queryFn({ signal: new AbortController().signal })
// @ts-expect-error no mutation options for a GET
api.getProductionLineMutationOptions
// @ts-expect-error no query options for a mutation
api.createProductionLineQueryOptions
