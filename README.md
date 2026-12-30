# typegen

Generate TypeScript from an OpenAPI 3.0 or 3.1 document: types for every schema, Zod schemas that match them exactly, branded ID types, and a typed client with TanStack Query options.

```ts
const { data } = useQuery(getOrderQueryOptions({ path: { id } })) // data: Order | undefined
const save = useMutation({ ...updateOrderMutationOptions(), onSuccess })
save.mutate({ path: { id }, body: { note: 'Leave at the door' } }) // body is type-checked
```

- **Types**: one TypeScript type per schema, with optional properties, nullable values, enums, `allOf`, `oneOf` and maps.
- **Zod**: one Zod 4 schema per type. Each is declared as `z.ZodType<Type>`, so the compiler proves the schema and the type agree.
- **Branded IDs**: `x-brand: OrderId` turns an ID into its own type, so an `OrderId` can't be passed where a `CustomerId` is expected.
- **Client**: one function per operation, plus `queryOptions` for GETs and `mutationOptions` for everything else (TanStack Query, Vue or React).
- **Validation**: request bodies are checked before they're sent, responses when they arrive.
- **Any HTTP library**: the generated code calls one function you provide, so fetch, ofetch, axios or your own wrapper all work.
- **Readable output**: plain TypeScript files formatted with Prettier, meant to be committed. The generated code imports only `zod`, your query library and your runtime module.

## Contents

- [Installation](#installation)
- [Quick start](#quick-start)
- [Generated files](#generated-files)
- [Configuration](#configuration)
- [The client](#the-client)
- [Branded IDs](#branded-ids)
- [Zod schemas](#zod-schemas)
- [Custom output with `renderEach`](#custom-output-with-rendereach)
- [Supported OpenAPI](#supported-openapi)
- [Development](#development)

## Installation

```sh
npm install --save-dev github:satanio/typegen#<commit>
npm install zod   # needed for `zod: true` and for the client
```

Requires Node 22.18 or newer. Pin a commit and upgrade on purpose: after changing it, regenerate and run your type check.

## Quick start

**1. Configure.** Create `typegen.config.mjs`:

```js
import { createClientRenderer } from '@satanio/typegen/client'

export default {
  inputDoc: 'openapi.yaml',
  outputDir: 'src/api',
  zod: true,
  endpoints: createClientRenderer({ runtimeModule: '@/api-runtime' }),
}
```

**2. Connect your HTTP library.** Create the module named in `runtimeModule`, here `src/api-runtime.ts`:

```ts
import { ofetch } from 'ofetch'
import { createApiCall } from '@satanio/typegen/runtime'

export { ApiValidationError, type CallOptions } from '@satanio/typegen/runtime'

export const apiCall = createApiCall((url, method, body, { signal }) =>
  ofetch(url, { baseURL: '/api', method, body, signal }),
)
```

**3. Generate.**

```sh
npx typegen typegen.config.mjs
```

Run it again whenever the OpenAPI document changes, and commit the output.

## Generated files

| File | Contents |
|---|---|
| `schemas.ts` | `export type Order = { … }` for every schema in `components.schemas`, plus the `Brand` helper type |
| `params.ts` | Query parameter types per operation, e.g. `GetApiOrdersParams` for `GET /api/orders` |
| `zod.ts` | `export const Order: z.ZodType<s.Order> = z.object({ … })` per schema (with `zod: true`) |
| `endpoints.ts` | Whatever `endpoints.renderEach` produces; with `createClientRenderer`, the client |
| `index.ts` | Re-exports all of the above. The Zod schemas come out as the `zod` namespace, because their names match the types |

## Configuration

`typegen.config.mjs` default-exports an object:

| Option | Required | Description |
|---|---|---|
| `inputDoc` | yes | Path to the OpenAPI 3.0 or 3.1 document (YAML or JSON) |
| `outputDir` | yes | Folder for the generated files; it's created if missing |
| `zod` | no | `true` to generate `zod.ts`. Constructs it can't express become `z.unknown()`, with a warning |
| `endpoints` | no | `{ renderEach, renderModule }` to generate `endpoints.ts`: either `createClientRenderer(...)` or your own (see below) |
| `hooks.before` | no | Async function called before the document is read, e.g. to download or generate it |
| `hooks.after` | no | Async function called after the files are written, e.g. to run Prettier |

Relative paths are resolved from the config file's folder. The CLI takes the config path as its only argument and defaults to `./typegen.config.mjs`.

## The client

`createClientRenderer(options)` from `@satanio/typegen/client`:

| Option | Default | Description |
|---|---|---|
| `runtimeModule` | (required) | Module that exports `apiCall` and `CallOptions` (step 2 of the quick start) |
| `queryModule` | `'@tanstack/vue-query'` | Where `queryOptions` and `mutationOptions` come from. `'@tanstack/react-query'` works the same way |
| `zodModule` | `'./zod'` | Where the Zod schemas are imported from |

Every operation needs an `operationId`, which becomes the function name (first letter lowercased). Operations without a 2xx response, such as redirects, are skipped.

### Functions

```ts
/** PUT /api/orders/{id} */
export function updateOrder(
  args: { path: { id: OrderId }; body: s.UpdateOrderRequest },
  options?: CallOptions,
): Promise<void>
```

- `args` holds what the operation declares: `path`, `query` and `body`. It's left out when there is nothing to pass, and optional when nothing in it is required.
- The return type comes from the first 2xx response, so a `201` on a create is typed. A response without a JSON body resolves to `void`.
- Path parameters are URL-encoded.
- Undefined query values are left out of the query string.

### Query and mutation options

```ts
getOrderQueryOptions(args, options?) // GET: { queryKey: ['getOrder', args], queryFn }
updateOrderMutationOptions(options?) // other methods: { mutationKey: ['updateOrder'], mutationFn }
```

- The `queryFn` passes TanStack's abort `signal` through to your `send`.
- A mutation's variables are the function's `args`, so `mutate({ path, body })` is fully typed.
- Spread the options and add your own settings: `useQuery({ ...getOrderQueryOptions(args), staleTime: 60_000 })`.

### Runtime

`createApiCall(send)` from `@satanio/typegen/runtime` returns the `apiCall` the generated functions use:

```ts
type Send = (
  url: string,
  method: Method,
  body: Body | undefined,
  options: CallOptions,
) => Promise<unknown>
```

- **Requests**: if the request body's schema is a `$ref`, the body is parsed with its Zod schema first. An invalid body is not sent. A valid one is sent as parsed, so unknown keys are stripped.
- **Responses**: if the response schema is a `$ref`, the response is parsed with its Zod schema and the parsed value is returned, so branded IDs come out branded.
- **Errors**: a failed check throws `ApiValidationError` with `direction` (`'request'` or `'response'`), `method`, `url`, `issues` and `cause` (the `ZodError`).
- **Options**: `CallOptions` has `signal` and `silent`. Both are passed through to `send`, which can use `silent`, for example, to skip a global loading indicator.

## Branded IDs

Add `x-brand` to a schema, a property or a parameter:

```yaml
Order:
  type: object
  required: [id, customerId]
  properties:
    id: { type: string, format: uuid, x-brand: OrderId }
    customerId: { type: string, format: uuid, x-brand: CustomerId }
```

```ts
export type Order = { id: Brand<string, 'OrderId'>; customerId: Brand<string, 'CustomerId'> }
```

- A branded ID can be used anywhere a `string` is expected. The reverse doesn't work: a plain string or a different brand is rejected where an `OrderId` is required.
- IDs returned by validated responses are already branded, so they can be passed straight into the next call: `getOrder({ path: { id: created.id } })`.
- Brands exist only at compile time; `Brand<T, B>` adds nothing at runtime.

## Zod schemas

- Schemas are declared in dependency order. Schemas that refer to each other in a cycle are connected through `z.lazy`.
- `z.object` strips keys the document doesn't declare.
- String formats become validators: `uuid` → `z.uuid()`, `date-time` → `z.iso.datetime({ offset: true })`, `date` → `z.iso.date()`, `email` → `z.email()`, `uri` → `z.url()`. Other formats are plain strings, with a warning.
- Use them directly, e.g. for forms: `import { zod } from './api'`, then `zod.CreateOrderRequest.parse(values)`.

## Custom output with `renderEach`

To generate something other than the built-in client, pass your own `endpoints`:

```js
endpoints: {
  renderEach: (endpoint) => `'${endpoint.method} ${endpoint.path}': ${endpoint.responseType};`,
  renderModule: ({ content }) => `export type Responses = { ${content} };`,
}
```

`renderEach` is called once per operation and returns TypeScript as a string, or `null` to skip the operation. Its argument:

| Property | Type | Example |
|---|---|---|
| `method` | `string` | `'post'` |
| `path` | `string` | `'/api/orders/{id}'` |
| `operationId` | `string \| null` | `'updateOrder'` |
| `pathType` | `string` | a template literal type of the path, parameters typed |
| `pathParams` | `{ name, type }[]` | `[{ name: 'id', type: "s.Brand<string, 'OrderId'>" }]` |
| `paramsType` | `string` | `'p.GetApiOrdersParams'`, or `'{}'` when there are none |
| `paramsExpected` / `paramsRequired` | `boolean` | whether there are query parameters, and whether any is required |
| `requestType` / `responseType` | `string` | `'s.UpdateOrderRequest'`, `'Blob'` for octet-stream, or `'unknown'` |
| `requestSchemaName` / `responseSchemaName` | `string \| null` | `'UpdateOrderRequest'` when the body is a `$ref` |
| `bodyExpected` / `bodyReturned` | `boolean` | whether there is a request body, and whether there is a response body |
| `successStatus` | `string \| null` | `'201'` (the first 2xx) |
| `operation` | `object` | the raw operation from the document |

In the generated file, schema types are available as `s.*` and query parameter types as `p.*`. Their imports are added only when the code uses them. `renderModule({ content })` wraps the joined output; add your own imports there.

## Supported OpenAPI

- **Versions**: OpenAPI 3.0 and 3.1, as YAML or JSON. 3.1 documents are rewritten into the 3.0 form first, so both produce the same output:

  | OpenAPI 3.1 | Generated as |
  |---|---|
  | `type: [string, 'null']` | `string \| null` (like 3.0's `nullable: true`) |
  | `type: [integer, string]` | `number \| string` |
  | `oneOf` / `anyOf` with `{ type: 'null' }` | `Customer \| null` |
  | `const: order` | `'order'` |
  | `prefixItems` (with `items: false`) | a tuple, e.g. `[number, number]`; `items` types the rest |
  | `application/octet-stream` without `format: binary` | `Blob` |

- **Schemas**: `type`, `properties`, `required`, `nullable`, `enum` (with or without `type`), `const`, `items`, `prefixItems`, `$ref`, `allOf` (a parent's `required` applies to its inline members), `oneOf`, `anyOf` (typed as a union), `additionalProperties`, `deprecated`, and `x-brand`.
- **Not supported**: `$defs` and `$ref`s outside `#/components/schemas`, `if`/`then`/`else`, `not`, `patternProperties`, `components.pathItems` and webhooks. Validation keywords (`minLength`, `pattern`, `minimum`, …) aren't turned into Zod checks.
- **Parameters**: path and query, declared on the path or the operation, and `$ref`s to `components.parameters`.
- **Bodies**: `application/json`; `application/octet-stream` is typed as `Blob`.

## Development

```sh
npm install
npm test
```

The tests generate code from the fixtures in `test/fixtures/` (`x-brand.yaml` for OpenAPI 3.0, `openapi31.yaml` for 3.1), type-check it with `tsc`, and run the generated client and Zod schemas against the real runtime with a fake transport.

## License

MIT, see [LICENSE](LICENSE).
