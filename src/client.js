// fork: not part of upstream typegen. A `renderEach`/`renderModule` pair that turns every
// operation into a typed client function plus TanStack Query options:
//   - every operation with a 2xx response → `name(args, options)` over the runtime's `apiCall`;
//   - GET → `nameQueryOptions(args, options)` (key `['name', args]`);
//   - POST/PUT/PATCH/DELETE → `nameMutationOptions(options)` (key `['name']`, variables = args).
// A `$ref`'d JSON request body is validated with its Zod schema before it is sent, a `$ref`'d
// JSON response after it arrives (needs `zod: true`). The runtime module must export
// `apiCall` and `CallOptions`; build it with `createApiCall` from `@satanio/typegen/runtime`.

const lowerFirst = s => s[0].toLowerCase() + s.slice(1);

export function createClientRenderer({
	runtimeModule,
	queryModule = '@tanstack/vue-query',
	zodModule = './zod',
}) {
	return {
		renderEach,
		renderModule: ({ content }) => {
			const queryImports = ['queryOptions', 'mutationOptions'].filter(name =>
				new RegExp(`\\b${name}\\(`).test(content)
			);
			return [
				...(queryImports.length > 0
					? [`import { ${queryImports.join(', ')} } from '${queryModule}';`]
					: []),
				`import { apiCall, type CallOptions } from '${runtimeModule}';`,
				...(/\bzs\./.test(content) ? [`import * as zs from '${zodModule}';`] : []),
				content,
			].join('\n');
		},
	};
}

function renderEach(endpoint) {
	const {
		method,
		path,
		operationId,
		successStatus,
		bodyReturned,
		requestSchemaName,
		responseSchemaName,
	} = endpoint;

	// No 2xx response (e.g. a redirecting OAuth callback): nothing to call.
	if (successStatus === null || operationId === null) {
		return null;
	}

	const name = lowerFirst(operationId);
	const args = argsType(endpoint);
	const argsParam = args === null ? '' : `args${args.required ? '' : '?'}: ${args.type}`;
	const callParts = [`method: '${method.toUpperCase()}'`];
	if (endpoint.paramsExpected) {
		callParts.push(`query: args${args.required ? '' : '?'}.query`);
	}
	if (endpoint.bodyExpected) {
		callParts.push('body: args.body');
		// Only a $ref'd JSON body has a Zod schema; an inline one is sent unvalidated.
		if (requestSchemaName !== null) {
			callParts.push(`requestSchema: zs.${requestSchemaName}`);
		}
	}
	// Only a $ref'd JSON response can be validated; an inline or missing schema returns void.
	const validated = bodyReturned && responseSchemaName !== null;
	if (validated) {
		callParts.push(`responseSchema: zs.${responseSchemaName}`);
	}
	const returnType = validated ? `s.${responseSchemaName}` : 'void';

	const fn = `
/** ${method.toUpperCase()} ${path} */
export function ${name}(${argsParam ? `${argsParam}, ` : ''}options: CallOptions = {}): Promise<${returnType}> {
  return apiCall(${pathExpression(path)}, { ${callParts.join(', ')} }, options);
}`;

	if (method === 'get') {
		const keyArgs = args === null ? '' : ', args';
		return `${fn}
export function ${name}QueryOptions(${argsParam ? `${argsParam}, ` : ''}options: Omit<CallOptions, 'signal'> = {}) {
  return queryOptions({
    queryKey: ['${name}'${keyArgs}] as const,
    queryFn: ({ signal }) => ${name}(${args === null ? '' : 'args, '}{ ...options, signal }),
  });
}`;
	}

	// Variables are the same `args` the plain function takes; per-call options (no signal:
	// TanStack does not cancel mutations) are fixed when the options object is built.
	return `${fn}
export function ${name}MutationOptions(options: Omit<CallOptions, 'signal'> = {}) {
  return mutationOptions({
    mutationKey: ['${name}'] as const,
    mutationFn: (${argsParam}) => ${name}(${args === null ? '' : 'args, '}options),
  });
}`;
}

function pathExpression(path) {
	const template = path.replace(
		/\{([^}]+)\}/g,
		(_, name) => `\${encodeURIComponent(args.path.${name})}`
	);
	return template === path ? `'${path}'` : `\`${template}\``;
}

function argsType({
	pathParams,
	bodyExpected,
	requestType,
	paramsExpected,
	paramsRequired,
	paramsType,
}) {
	const members = [];
	if (pathParams.length > 0) {
		members.push(
			`path: { ${pathParams.map(({ name, type }) => `${name}: ${type}`).join('; ')} }`
		);
	}
	if (paramsExpected) {
		members.push(`query${paramsRequired ? '' : '?'}: ${paramsType}`);
	}
	if (bodyExpected) {
		members.push(`body: ${requestType}`);
	}
	if (members.length === 0) {
		return null;
	}
	const required = pathParams.length > 0 || paramsRequired || bodyExpected;
	return { type: `{ ${members.join('; ')} }`, required };
}
