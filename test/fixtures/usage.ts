// Type-level expectations for the fixture output; checked by `tsc` in typegen.test.js.
import type * as p from '../.out/params'
import type * as s from '../.out/schemas'
import type { Endpoints } from '../.out/endpoints'
import * as zs from '../.out/zod'

declare const lineId: s.ProductionLine['id']
declare const machineId: s.Machine['id']

export const asString: string = lineId
// @ts-expect-error brands do not mix
export const mixed: s.ProductionLine['id'] = machineId
// @ts-expect-error a plain string is not a branded ID
export const plain: s.ProductionLine['id'] = 'abc'

export const minimal: s.ProductionLine = { id: lineId, name: 'x', status: 'active', privileges: ['view'] }
// @ts-expect-error a typeless enum is still typed by its values
export const badPrivilege: s.ProductionLine['privileges'][number] = 'delete'
// @ts-expect-error the allOf parent requires `machines`
export const noMachines: s.ProductionLineDetail = { ...minimal }

export const created: Endpoints['post /api/production-lines']['response'] = { id: lineId }
export const linePath: Endpoints['get /api/production-lines/{id}']['path'] = `/api/production-lines/${lineId}`
// @ts-expect-error a plain string is not a branded path segment
export const badPath: Endpoints['get /api/production-lines/{id}']['path'] = '/api/production-lines/abc'
export const query: p.GetApiProductionLinesParams = { stock_type: 'line', offset: 0 }

// Zod output is the generated type, brand included.
export const fromZod: s.ProductionLine['id'] = zs.ProductionLine.parse({}).id
