import {
	BRAND_TYPE_NAME,
	MODULE_HEADER,
	byEntryKey,
	formatTs,
	generateType,
} from './common.js';

// fork: target of `x-brand`. A phantom property keeps brands apart without any runtime cost.
const BRAND_TYPE =
	'declare const brand: unique symbol;\n' +
	`export type ${BRAND_TYPE_NAME}<T, B extends string> = T & { readonly [brand]: B };`;

export async function generateSchemaTypes(openapiDoc) {
	const aliases = Object.entries(openapiDoc.components?.schemas ?? {})
		.sort(byEntryKey)
		.map(([name, schema]) => generateTypeAlias(name, schema));

	return aliases.length > 0
		? formatTs(`${MODULE_HEADER}\n${BRAND_TYPE}\n\n${aliases.join('\n\n')}`)
		: null;
}

function generateTypeAlias(name, schema) {
	return `export type ${name} = ${generateType(schema)}`;
}
