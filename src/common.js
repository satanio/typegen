import { format } from 'prettier';

export const HTTP_METHODS = [
	'delete',
	'get',
	'head',
	'options',
	'patch',
	'post',
	'put',
	'trace',
];

export const MODULE_HEADER =
	'/* This file has been automatically generated */\n' +
	'/* eslint-disable */\n';

export const MODULE_NAME_BARREL = 'index';
export const MODULE_NAME_ENDPOINTS = 'endpoints';
export const MODULE_NAME_PARAMS = 'params';
export const MODULE_NAME_SCHEMAS = 'schemas';
export const MODULE_NAME_ZOD = 'zod';

export function byEntryKey([key1], [key2]) {
	return key1.localeCompare(key2);
}

export function capitalize(string) {
	return string.length > 0 ? string[0].toUpperCase() + string.slice(1) : '';
}

export function extractEndpoints(openapiDoc) {
	return Object.entries(openapiDoc.paths ?? {}).flatMap(([path, pathItem]) =>
		HTTP_METHODS.map(method => [method, pathItem[method]])
			.filter(([, operation]) => operation != null)
			.map(([method, operation]) => ({ method, path, operation }))
	);
}

export function filterRecord(record, predicate) {
	return Object.fromEntries(
		Object.entries(record).filter(([key, value]) => predicate(value, key))
	);
}

export async function formatTs(tsCode, { breakLines = true } = {}) {
	return await format(tsCode, {
		parser: 'babel-ts',
		singleQuote: true,
		useTabs: true,
		printWidth: breakLines ? PRINT_WIDTH_DEFAULT : PRINT_WIDTH_LARGE,
	});
}

export function generateImport(namespace, moduleName) {
	return `import * as ${namespace} from './${moduleName}';`;
}

export function generateParamsTypeName(method, path) {
	const camelMethod = capitalize(method);
	const camelPath = path
		.split(/[^\w]+/)
		.map(capitalize)
		.join('');

	return `${camelMethod}${camelPath}Params`;
}

export function generateType(schema, namespace = null) {
	const genChildType = subSchema => generateType(subSchema, namespace);
	const qualify = name => (namespace != null ? `${namespace}.${name}` : name);

	if (schema === true || schema == null) {
		return 'unknown';
	}

	if (schema.nullable) {
		return `(${genChildType({ ...schema, nullable: false })} | null)`;
	}

	// fork: `x-brand: ProductionLineId` turns a primitive into a branded type.
	if (typeof schema['x-brand'] === 'string') {
		const { 'x-brand': brandName, ...rest } = schema;
		return `${qualify(BRAND_TYPE_NAME)}<${genChildType(rest)}, '${brandName}'>`;
	}

	if ('$ref' in schema) {
		return qualify(schema.$ref.split('/').at(-1));
	}

	if ('oneOf' in schema) {
		return `(${schema.oneOf.map(genChildType).join(' | ')})`;
	}

	// fork: `anyOf` is a union too (TypeScript can't express "at least one of").
	if ('anyOf' in schema) {
		return `(${schema.anyOf.map(genChildType).join(' | ')})`;
	}

	if ('allOf' in schema) {
		// fork: a parent's `required` applies to properties declared in its inline allOf members.
		const members = schema.allOf.map(member =>
			schema.required != null && !('$ref' in member)
				? {
						...member,
						required: [
							...(member.required ?? []),
							...schema.required,
						],
				  }
				: member
		);
		return `(${members.map(genChildType).join(' & ')})`;
	}

	// fork: an enum is typed by its values, whether or not it declares a `type`.
	if (Array.isArray(schema.enum)) {
		return `(${schema.enum.map(o => JSON.stringify(o)).join(' | ')})`;
	}

	// fork: `properties` without `type` is still an object (common in allOf members).
	const type = schema.type ?? ('properties' in schema ? 'object' : undefined);

	switch (type) {
		case 'null':
		case 'number':
		case 'boolean':
			return type;

		case 'integer':
			return 'number';

		case 'string':
			return 'string';

		case 'object':
			if (
				'additionalProperties' in schema &&
				schema.additionalProperties !== false
			) {
				const type = genChildType(schema.additionalProperties);
				return `Record<string, ${type}>`;
			}

			const required = new Set(schema.required ?? []);
			const properties = Object.entries(schema.properties ?? {})
				.sort(byEntryKey)
				.map(([propKey, propSchema]) =>
					generateProperty(
						propKey,
						propSchema,
						genChildType,
						required.has(propKey)
					)
				)
				.join(' ');

			return `{ ${properties} }`;

		case 'array':
			// fork: OpenAPI 3.1 tuples; `items` (unless false) types the rest.
			if (Array.isArray(schema.prefixItems)) {
				const members = schema.prefixItems.map(genChildType);
				if (schema.items != null && schema.items !== false) {
					members.push(`...${genChildType(schema.items)}[]`);
				}
				return `[${members.join(', ')}]`;
			}
			return 'items' in schema && schema.items !== false
				? `${genChildType(schema.items)}[]`
				: 'unknown[]';

		default:
			return 'unknown';
	}
}

export const BRAND_TYPE_NAME = 'Brand';

export function mapRecord(record, mapper) {
	return Object.fromEntries(
		Object.entries(record).map(([key, value]) => [key, mapper(value, key)])
	);
}

const PRINT_WIDTH_DEFAULT = 80;
const PRINT_WIDTH_LARGE = 1000;

// fork: properties not listed in `required` are optional.
function generateProperty(key, schema, genType, required) {
	const property = `'${key}'${required ? '' : '?'}: ${genType(schema)};`;
	return schema.deprecated ? `/** @deprecated */ ${property}` : property;
}
