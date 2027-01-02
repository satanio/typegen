import {
	MODULE_HEADER,
	MODULE_NAME_PARAMS,
	MODULE_NAME_SCHEMAS,
	extractEndpoints,
	formatTs,
	generateImport,
	generateParamsTypeName,
	generateType,
} from './common.js';

export async function generateEndpoints(
	openapiDoc,
	schemasGenerated,
	paramsGenerated,
	renderEach,
	renderModule
) {
	const endpoints = extractEndpoints(openapiDoc)
		.sort((a, b) => b.path.localeCompare(a.path))
		.map(({ operation, path, method }) =>
			generateEndpoint(method, path, operation, renderEach)
		)
		.filter(endpoint => endpoint != null);

	if (endpoints.length === 0) {
		return null;
	}

	// fork: import a namespace only when the rendered code uses it (`noUnusedLocals`).
	const rendered = endpoints.join('\n');
	const imports = [
		...(schemasGenerated && new RegExp(`\\b${NAMESPACE_SCHEMAS}\\.`).test(rendered)
			? [generateImport(NAMESPACE_SCHEMAS, MODULE_NAME_SCHEMAS)]
			: []),
		...(paramsGenerated && new RegExp(`\\b${NAMESPACE_PARAMS}\\.`).test(rendered)
			? [generateImport(NAMESPACE_PARAMS, MODULE_NAME_PARAMS)]
			: []),
	];

	const output = [
		MODULE_HEADER,
		...(imports.length > 0 ? [imports.join('\n')] : []),
		renderModule({ content: endpoints.join('\n') }),
	].join('\n\n');

	return formatTs(output, { breakLines: false });
}

const NAMESPACE_PARAMS = 'p';
const NAMESPACE_SCHEMAS = 's';
const PATH_PARAM_REGEX = /^\{(.+)\}$/;

function generateEndpoint(method, path, operation, render) {
	const { parameters = [] } = operation;
	const pathParams = parameters.filter(param => param.in === 'path');
	const queryParams = parameters.filter(param => param.in === 'query');
	// fork: upstream only looked at `200`; take the first 2xx (201 for creates).
	const [successStatus, successResponse] = findSuccessResponse(operation);

	return render({
		method,
		path,
		pathType: generatePathType(path, pathParams),
		paramsType: generateParamsType(method, path, queryParams),
		requestType:
			operation.requestBody != null
				? generateBodyType(operation.requestBody)
				: 'unknown',
		responseType:
			successResponse != null
				? generateBodyType(successResponse)
				: 'unknown',
		paramsExpected: queryParams.length > 0,
		paramsRequired: queryParams.some(({ required }) => required),
		bodyExpected: operation.requestBody != null,
		bodyReturned: successResponse?.content != null,
		// fork: extra input so renderEach can build a client, not only a type map.
		operationId: operation.operationId ?? null,
		successStatus,
		pathParams: pathParams.map(({ name, schema }) => ({
			name,
			type: generateType(schema, NAMESPACE_SCHEMAS),
		})),
		requestSchemaName: refName(
			operation.requestBody?.content?.['application/json']?.schema
		),
		responseSchemaName: refName(
			successResponse?.content?.['application/json']?.schema
		),
		operation,
	});
}

function findSuccessResponse(operation) {
	return (
		Object.entries(operation.responses ?? {})
			.filter(([status]) => /^2\d\d$/.test(status))
			.sort(([a], [b]) => a.localeCompare(b))[0] ?? [null, null]
	);
}

function refName(schema) {
	return schema?.$ref?.split('/').at(-1) ?? null;
}

function generatePathType(path, params) {
	const inputSegments = path.slice(1).split('/');
	const outputSegments = inputSegments.map(generatePathSegment(params));
	const hasParams = inputSegments.some(segment =>
		PATH_PARAM_REGEX.test(segment)
	);

	return hasParams
		? `\`/${outputSegments.join('/')}\``
		: `'/${outputSegments.join('/')}'`;
}

function generatePathSegment(params) {
	const outputTypeByParam = Object.fromEntries(
		// fork: upstream omitted the namespace, so a $ref or branded param type was unresolved.
		params.map(({ name, schema }) => [
			name,
			generateType(schema, NAMESPACE_SCHEMAS),
		])
	);

	return segment => {
		const paramName = segment.match(PATH_PARAM_REGEX)?.[1];
		return paramName != null
			? `\${${outputTypeByParam[paramName] ?? 'never'}}`
			: segment;
	};
}

function generateParamsType(method, path, queryParams) {
	return queryParams.length > 0
		? `${NAMESPACE_PARAMS}.${generateParamsTypeName(method, path)}`
		: '{}';
}

function generateBodyType(body) {
	// fork: 3.0 marks binary with `format: binary`; 3.1 drops it (empty schema or
	// `contentMediaType`). Any octet-stream body is a Blob.
	const isBlobType = body?.content?.['application/octet-stream'] != null;
	const schema = body?.content?.['application/json']?.schema;
	return isBlobType
		? 'Blob'
		: schema != null
		? generateType(schema, NAMESPACE_SCHEMAS)
		: 'unknown';
}
