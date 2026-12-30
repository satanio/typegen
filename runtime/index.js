// Runtime for clients generated with `createClientRenderer` (src/client.js). Framework-free:
// the caller supplies `send`, the transport (fetch, ofetch, axios, an app's own wrapper).

/** A request body or response that does not match the spec. `cause` is the `ZodError`. */
export class ApiValidationError extends Error {
	constructor(direction, method, url, error) {
		super(`Invalid ${direction} for ${method} ${url}`, { cause: error });
		this.name = 'ApiValidationError';
		this.direction = direction;
		this.method = method;
		this.url = url;
		this.issues = error.issues;
	}
}

export function createApiCall(send) {
	return async function apiCall(
		path,
		{ method, query, body, requestSchema, responseSchema },
		options
	) {
		const url = withQuery(path, query);
		const validate = (direction, schema, value) => {
			const result = schema.safeParse(value);
			if (!result.success) {
				throw new ApiValidationError(direction, method, url, result.error);
			}
			return result.data;
		};

		// A request body is validated (and stripped of unknown keys) before anything is sent.
		const payload =
			requestSchema === undefined ? body : validate('request', requestSchema, body);
		const data = await send(url, method, payload, options);
		// Generated functions without a response schema are typed `Promise<void>`.
		return responseSchema === undefined
			? undefined
			: validate('response', responseSchema, data);
	};
}

function withQuery(path, query) {
	if (query === undefined) {
		return path;
	}
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(query)) {
		if (value !== undefined) {
			params.set(key, String(value));
		}
	}
	const search = params.toString();
	return search.length > 0 ? `${path}?${search}` : path;
}
