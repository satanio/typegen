// Test runtime for the generated client: the package's real runtime (validation, query
// string) over a fake transport that records each call and answers with `nextResponse`.
// Copied to test/.out-client/ by the tests, hence the path.
import { createApiCall, type Body, type Method } from '../../runtime/index.js'

export { ApiValidationError, type CallOptions } from '../../runtime/index.js'

export const sent: { url: string; method: Method; body: Body | undefined; signal?: AbortSignal }[] = []
export const transport = { nextResponse: undefined as unknown }

export const apiCall = createApiCall(async (url, method, body, { signal }) => {
  sent.push({ url, method, body, signal })
  return transport.nextResponse
})
