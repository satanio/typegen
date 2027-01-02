// fork: not part of upstream typegen. Generates Zod 4 schemas from `components.schemas`
// for an OpenAPI 3.0 / 3.1 subset: object, required, nullable, enum (with or without
// `type`), array, tuple (`prefixItems`), $ref, allOf, oneOf, anyOf, additionalProperties,
// a few string formats, and `x-brand`. Anything else becomes `z.unknown()` and is reported.
//
// Every schema is annotated `z.ZodType<s.Name>`, so `tsc` proves that what Zod parses
// is exactly the type typegen generated: the two generators check each other.

import {
	BRAND_TYPE_NAME,
	MODULE_HEADER,
	MODULE_NAME_SCHEMAS,
	byEntryKey,
	formatTs,
	generateType,
} from './common.js';

const TYPES_NAMESPACE = 's';

const STRING_FORMATS = {
	uuid: 'z.uuid()',
	'date-time': 'z.iso.datetime({ offset: true })',
	date: 'z.iso.date()',
	email: 'z.email()',
	uri: 'z.url()',
};

export async function generateZodSchemas(openapiDoc, { onUnsupported = () => {} } = {}) {
	const schemas = openapiDoc.components?.schemas ?? {};
	const names = Object.keys(schemas).sort();
	if (names.length === 0) {
		return null;
	}

	const { order, cyclic } = sortByDependencies(schemas, names);
	const declarations = order.map(name => {
		const ctx = { name, cyclic, defined: new Set(), onUnsupported };
		return (
			`export const ${name}: z.ZodType<${TYPES_NAMESPACE}.${name}> = ` +
			`${toZod(schemas[name], ctx)};`
		);
	});

	const output = [
		MODULE_HEADER,
		"import { z } from 'zod';",
		`import type * as ${TYPES_NAMESPACE} from './${MODULE_NAME_SCHEMAS}';`,
		...declarations,
	].join('\n\n');

	return formatTs(output);
}

function toZod(schema, ctx, path = ctx.name) {
	const child = (sub, segment) => toZod(sub, ctx, `${path}.${segment}`);

	if (schema === true || schema == null) {
		return 'z.unknown()';
	}

	if (schema.nullable) {
		return `${child({ ...schema, nullable: false }, '(nullable)')}.nullable()`;
	}

	if (typeof schema['x-brand'] === 'string') {
		const { 'x-brand': brand, ...rest } = schema;
		const base = generateType(rest, TYPES_NAMESPACE);
		return (
			`${child(rest, '(brand)')}.transform(` +
			`(v) => v as ${TYPES_NAMESPACE}.${BRAND_TYPE_NAME}<${base}, '${brand}'>)`
		);
	}

	if ('$ref' in schema) {
		const target = schema.$ref.split('/').at(-1);
		// A schema referring to one declared later (only possible in a cycle) must be lazy.
		return ctx.cyclic.has(target) ? `z.lazy(() => ${target})` : target;
	}

	if ('oneOf' in schema) {
		return `z.union([${schema.oneOf.map((s, i) => child(s, `oneOf[${i}]`)).join(', ')}])`;
	}

	if ('anyOf' in schema) {
		return `z.union([${schema.anyOf.map((s, i) => child(s, `anyOf[${i}]`)).join(', ')}])`;
	}

	if ('allOf' in schema) {
		const members = schema.allOf.map((member, i) =>
			child(
				schema.required != null && !('$ref' in member)
					? { ...member, required: [...(member.required ?? []), ...schema.required] }
					: member,
				`allOf[${i}]`
			)
		);
		return members.reduce((acc, member) => `z.intersection(${acc}, ${member})`);
	}

	if (Array.isArray(schema.enum)) {
		const values = schema.enum;
		if (values.every(v => typeof v === 'string')) {
			return `z.enum([${values.map(v => JSON.stringify(v)).join(', ')}])`;
		}
		const literals = values.map(v => `z.literal(${JSON.stringify(v)})`);
		return literals.length === 1 ? literals[0] : `z.union([${literals.join(', ')}])`;
	}

	const type = schema.type ?? ('properties' in schema ? 'object' : undefined);

	switch (type) {
		case 'string': {
			if (schema.format != null && !(schema.format in STRING_FORMATS)) {
				ctx.onUnsupported(`${path}: string format "${schema.format}" validated as plain string`);
			}
			return STRING_FORMATS[schema.format] ?? 'z.string()';
		}
		case 'integer':
			return 'z.number().int()';
		case 'number':
			return 'z.number()';
		case 'boolean':
			return 'z.boolean()';
		case 'null':
			return 'z.null()';
		case 'array': {
			if (Array.isArray(schema.prefixItems)) {
				const members = schema.prefixItems.map((s, i) => child(s, `[${i}]`));
				const rest =
					schema.items != null && schema.items !== false
						? `, ${child(schema.items, '[...]')}`
						: '';
				return `z.tuple([${members.join(', ')}]${rest})`;
			}
			const items = 'items' in schema && schema.items !== false;
			return `z.array(${items ? child(schema.items, '[]') : 'z.unknown()'})`;
		}
		case 'object': {
			if ('additionalProperties' in schema && schema.additionalProperties !== false) {
				return `z.record(z.string(), ${child(schema.additionalProperties, '{}')})`;
			}
			const required = new Set(schema.required ?? []);
			const props = Object.entries(schema.properties ?? {})
				.sort(byEntryKey)
				.map(([key, sub]) => {
					const value = child(sub, key);
					return `${propertyKey(key)}: ${required.has(key) ? value : `${value}.optional()`}`;
				});
			return `z.object({ ${props.join(', ')} })`;
		}
		default:
			ctx.onUnsupported(`${path}: no type, validated as z.unknown()`);
			return 'z.unknown()';
	}
}

function propertyKey(key) {
	return /^[A-Za-z_$][\w$]*$/.test(key) ? key : JSON.stringify(key);
}

// Declarations must come after the schemas they reference (a `const` used before its
// definition throws at import time). Depth-first topological sort; any schema on a
// cycle is referenced through `z.lazy` instead.
function sortByDependencies(schemas, names) {
	const order = [];
	const cyclic = new Set();
	const state = new Map(); // name -> 'visiting' | 'done'

	const visit = name => {
		if (state.get(name) === 'done') {
			return;
		}
		if (state.get(name) === 'visiting') {
			cyclic.add(name);
			return;
		}
		state.set(name, 'visiting');
		for (const dep of collectRefs(schemas[name])) {
			if (dep in schemas) {
				visit(dep);
			}
		}
		state.set(name, 'done');
		order.push(name);
	};

	names.forEach(visit);
	return { order, cyclic };
}

function collectRefs(schema, refs = new Set()) {
	if (schema == null || typeof schema !== 'object') {
		return refs;
	}
	if (typeof schema.$ref === 'string') {
		refs.add(schema.$ref.split('/').at(-1));
	}
	for (const value of Object.values(schema)) {
		collectRefs(value, refs);
	}
	return refs;
}
