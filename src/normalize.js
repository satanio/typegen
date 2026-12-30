// OpenAPI 3.1 support: rewrites the 3.1 (JSON Schema 2020-12) spellings the generators
// meet into the 3.0 form they already handle, so both versions share one code path and
// 3.0 documents pass through unchanged.
//
//   type: [string, 'null']  →  type: string, nullable: true
//   type: [string, number]  →  oneOf: [{ type: string }, { type: number }]
//   type: ['null']          →  type: 'null'
//   const: x                →  enum: [x]
//
// `anyOf`, `prefixItems` and `type: 'null'` are handled by the generators directly.

// Values under these keys are data, not schemas: never rewrite them.
const DATA_KEYS = new Set(['example', 'examples', 'default', 'enum', 'const', 'x-brand']);

export function normalizeOpenapiDoc(openapiDoc) {
	return normalize(openapiDoc);
}

function normalize(value) {
	if (Array.isArray(value)) {
		return value.map(normalize);
	}
	if (value === null || typeof value !== 'object') {
		return value;
	}

	const out = {};
	for (const [key, child] of Object.entries(value)) {
		out[key] = DATA_KEYS.has(key) ? child : normalize(child);
	}
	return normalizeSchema(out);
}

function normalizeSchema(schema) {
	let result = schema;

	if ('const' in result && !('enum' in result)) {
		const { const: value, ...rest } = result;
		result = { ...rest, enum: [value] };
	}

	if (Array.isArray(result.type)) {
		const { type: types, ...rest } = result;
		const nullable = types.includes('null');
		const others = types.filter(type => type !== 'null');

		if (others.length === 0) {
			result = { ...rest, type: 'null' };
		} else if (others.length === 1) {
			result = { ...rest, type: others[0], ...(nullable && { nullable: true }) };
		} else {
			// Each member keeps the keywords that apply to it (`items` for array, …).
			result = {
				oneOf: others.map(type => ({ ...rest, type })),
				...(nullable && { nullable: true }),
			};
		}
	}

	return result;
}
