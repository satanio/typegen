# Typegen (fork)

Fork of [`@adbros/typegen`](https://github.com/adbrosaci/typegen) 3.1.1 (MIT, original licence kept). On top of upstream it fixes type gaps and adds Zod schemas, branded IDs and a typed client with TanStack Query options. Every change in `src/` is marked `// fork:`.

## What the fork changes

**Fixes in the type generator**
- Properties not listed in `required` are optional (`?`).
- The response type comes from the first 2xx, so `201` creates are typed.
- An `enum` is typed by its values, with or without `type`.
- A parent's `required` applies to inline `allOf` members; `properties` without `type` is an object.
- Path-level parameters are no longer dropped when `components.parameters` exists.
- Query parameter names are kept whole (upstream turned `stock_type` into `stock`), and optional ones are no longer typed `| null`.
- Path parameter types get their namespace (a `$ref`'d or branded path param was unresolved).
- Namespace imports are emitted only when used (`noUnusedLocals`).

**New**
- `x-brand: OrderId` on a schema → `Brand<string, 'OrderId'>`, exported from `schemas.ts`.
- `zod: true` in the config → `zod.ts`, Zod 4 schemas for `components.schemas`, each declared `z.ZodType<s.Name>` so `tsc` proves it matches the generated type. Cycles go through `z.lazy`. The barrel exports it as the `zod` namespace.
- `renderEach` also gets `operationId`, `successStatus`, `pathParams`, `requestSchemaName`, `responseSchemaName` and the raw `operation`.
- `@satanio/typegen/client`: `createClientRenderer({ runtimeModule, queryModule? })` is a ready-made `endpoints` config. For each operation it renders a typed function, plus `queryOptions` (GET) or `mutationOptions` (POST/PUT/PATCH/DELETE). `queryModule` defaults to `@tanstack/vue-query`; `@tanstack/react-query` has the same helpers.
- `@satanio/typegen/runtime`: `createApiCall(send)` builds the `apiCall` that generated functions use. `$ref`'d JSON request bodies are validated before sending, responses after arrival; failures throw `ApiValidationError`. You supply `send`, so any HTTP client works.
- CLI: `typegen path/to/typegen.config.mjs`; relative paths resolve against the config's folder.

### Client example

```js
// typegen.config.mjs
import { createClientRenderer } from '@satanio/typegen/client';

export default {
  inputDoc: 'openapi.yaml',
  outputDir: 'src/api',
  zod: true,
  endpoints: createClientRenderer({ runtimeModule: '@/api-runtime' }),
};
```

```ts
// src/api-runtime.ts
import { ofetch } from 'ofetch';
import { createApiCall } from '@satanio/typegen/runtime';
export type { CallOptions } from '@satanio/typegen/runtime';

export const apiCall = createApiCall((url, method, body, { signal }) =>
  ofetch(url, { method, body, signal })
);
```

```ts
const { data } = useQuery(getOrderQueryOptions({ path: { id } }));
const save = useMutation({ ...updateOrderMutationOptions(), onSuccess });
```

Limits: OpenAPI 3.0 only (3.1 type arrays are not supported). The Zod generator covers object, required, nullable, enum, array, `$ref`, `allOf`, `oneOf`, `additionalProperties` and the formats `uuid`, `date-time`, `date`, `email` and `uri`; anything else becomes `z.unknown()` with a warning. Tests: `npm test` (Node ≥ 22.18).

Install from GitHub: `npm install --save-dev github:satanio/typegen#<commit>`.

---

The upstream README follows.

# Typegen

A simple generator of TypeScript types from OpenAPI docs.

## Installation

- Install the NPM package: `npm install --save-dev @adbros/typegen`.
- Create a `typegen.config.mjs` file and export a valid config object from it. See *Configuration* (below) for details.

## Usage

Each time the OpenAPI doc changes, run `npx typegen` in the directory containing `typegen.config.mjs`.

## Configuration

The `typegen.config.mjs` file should be present in the current working directory when running the `typegen` utility. (Usually, it makes most sense for it to reside in the project's root directory -- next to `package.json`, `tsconfig.json`, etc.).

The config object exported from  `typegen.config.mjs` (using ESM default export) should have the following properties:

- `inputDoc` **(required)** -- A string containing the path to the input *OpenAPI 3.0.x* doc.
- `outputDir` **(required)** -- A string containing the path to the output directory.
- `hooks` -- An optional child config object containing convenience funtions to be called before/after the type generation itself. Both functions are optional. Both are called with zero arguments. Both may return a promise; the program's execution will be blocked until the promise's resolution. Both may throw or return an eventually rejected promise, in which case the program will be prematurely terminated with a nonzero exit code.
  - `before` -- Called before the input doc is loaded. Useful e.g. for fetching the doc from an external source, generating the doc from other data, performing custom validation on the doc (and throwing/rejecting on failure to prevent the type generation itself), etc.
  - `after` -- Called after the type generation is finished and the files written. Useful e.g. for custom post-processing of the generated files.
- `endpoints` -- An optional child config object containing options related to the rendering of endpoints as arbitrary TypeScript constructs. If not given, `endpoints.ts` is not generated at all. If given, it **must contain**:
  - `renderEach` -- A function, called for each endpoint (i.e. each path-method pair), that maps available info about the given endpoint to a string containing arbitrary TypeScript code. If a [nullish](https://developer.mozilla.org/en-US/docs/Glossary/Nullish) value is returned from the function instead, the given endpoint is excluded from the output. The function is always called with a single argument -- an object containing the following properties:
    - `path` (`string`) -- the path as specified in the input doc;
    - `method` (`string`) -- the name of the HTTP method in lower case, e.g. `post`; 
    - `pathType` (`string`) -- a string literal type or template literal type describing the path including path parameters, e.g. ``` `/customer/${number}/invoices` ```;
    - `requestType` (`string`) -- the type of the request body, e.g. `Invoice`;
    - `responseType` (`string`) -- the type of the response body for status code `200`, e.g. `{ invoices: Invoice[]; totalCount: number }`;
    - `paramsType` (`string`) -- the type describing an object, where each property corresponds to a single query parameter accepted by the endpoint, e.g. `GetInvoicesParams` (defined in `params.ts` as e.g. `{ limit: number; offset: number }`);
    - `paramsExpected` (`boolean`) -- whether there is at least one query parameter accepted by the endpoint;
    - `paramsRequired` (`boolean`) -- whether there is at least one query parameter required by the endpoint;
    - `bodyExpected` (`boolean`) -- whether the endpoint expects a request body;
    - `bodyReturned` (`boolean`) -- whether the endpoint returns a body within each response with status code `200`.
  - `renderModule` -- A function which maps the concatenated output of `renderEach` calls to a string containing the final TypeScript module. It takes an object with the sole property `content`.

### Example

The following config defines the generation of a valid subtype of an [Axios](https://axios-http.com) instance, which only permits calls to existing endpoints using overloaded method signatures. This is useful because:

- calls to nonexistent endpoints are disallowed;
- correct request bodies/parameters are enforced;
- the return type -- corresponding to the matching endpoint's response type -- is automatically inferred for each valid call.

```js
export default {
  inputDoc: 'path/to/openapi.yaml',
  outputDir: 'path/to/output/directory'
  endpoints: {
    renderModule: ({ content }) => `export type Api = { ${content} };`,
    renderEach: ({
      method,
      pathType,
      requestType,
      responseType,
      paramsType,
      paramsExpected,
      paramsRequired,
    }) => {
      switch (method) {
        case 'get':
          return paramsExpected
            ? `${method}(
              path: ${pathType},
              config${paramsRequired ? '' : '?'}:
                { params: ${paramsType} },
            ): Promise<{ data: ${responseType} }>;`
            : `${method}(
              path: ${pathType},
            ): Promise<{ data: ${responseType} }>;`;
        case 'post':
        case 'put':
          return `${method}(
            path: ${pathType},
            body: ${requestType},
          ): Promise<{ data: ${responseType} }>;`;
        default:
          return `${method}(
            path: ${pathType},
          ): Promise<{ data: ${responseType} }>;`;
      }
    },
  },
};
```
