import {
	MODULE_HEADER,
	MODULE_NAME_SCHEMAS,
	byEntryKey,
	extractEndpoints,
	formatTs,
	generateImport,
	generateParamsTypeName,
	generateType,
} from './common.js';

export async function generateParamTypes(openapiDoc, schemasGenerated) {
	const aliases = extractEndpoints(openapiDoc)
		.filter(({ operation }) =>
			operation.parameters?.some(param => param.in === 'query')
		)
		.map(({ method, path, operation }) => [
			generateParamsTypeName(method, path),
			operation.parameters,
		])
		.sort(byEntryKey)
		.map(([name, params]) => generateTypeAlias(name, params));

	if (aliases.length === 0) {
		return null;
	}

	// fork: import the schemas only when a param refers to one (`noUnusedLocals`).
	const usesSchemas = aliases.some(alias =>
		new RegExp(`\\b${NAMESPACE_SCHEMAS}\\.`).test(alias)
	);
	const output = [
		...(schemasGenerated && usesSchemas
			? [generateImport(NAMESPACE_SCHEMAS, MODULE_NAME_SCHEMAS)]
			: []),
		...aliases,
	].join('\n\n');

	return formatTs(`${MODULE_HEADER}\n${output}`);
}

const NAMESPACE_SCHEMAS = 's';

function generateTypeAlias(typeName, params) {
	const properties = params
		.filter(param => param.in === 'query')
		.map(({ name, ...options }) => [sanitizeParamName(name), options])
		.sort(byEntryKey)
		.map(([name, { schema, required }]) =>
			generateProperty(name, schema, required)
		)
		.join(' ');

	return `export type ${typeName} = { ${properties} }`;
}

function generateProperty(name, schema, required) {
	// fork: upstream also added `| null` to optional params; ofetch drops `undefined` but
	// would send `null` as the string "null".
	const type = generateType(schema, NAMESPACE_SCHEMAS);
	return `${name}${required ? '' : '?'}: ${type};`;
}

// fork: upstream kept only the leading camelCase run of a name (`stock_type` became
// `stock`, `filter[name]` became `filter`); quote anything that is not an identifier.
function sanitizeParamName(name) {
	return /^[A-Za-z_$][\w$]*$/.test(name) ? name : `'${name}'`;
}
