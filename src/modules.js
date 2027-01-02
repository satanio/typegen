import {
	MODULE_HEADER,
	MODULE_NAME_BARREL,
	MODULE_NAME_ENDPOINTS,
	MODULE_NAME_PARAMS,
	MODULE_NAME_SCHEMAS,
	MODULE_NAME_ZOD,
} from './common.js';

import { generateEndpoints } from './endpoints.js';
import { generateParamTypes } from './params.js';
import { normalizeOpenapiDoc } from './normalize.js';
import { preprocessOpenapiDoc } from './preprocess.js';
import { generateSchemaTypes } from './schemas.js';
import { generateZodSchemas } from './zod.js';

export async function generateModules(
	rawOpenapiDoc,
	endpointsConfig = null,
	{ zod = false, onUnsupported } = {}
) {
	const openapiDoc = preprocessOpenapiDoc(normalizeOpenapiDoc(rawOpenapiDoc));
	const modules = new Map();

	const schemasModule = await generateSchemaTypes(openapiDoc);
	if (schemasModule != null) {
		modules.set(MODULE_NAME_SCHEMAS, schemasModule);
	}

	// fork: own Zod generator, enabled with `zod: true` in the config.
	if (zod) {
		const zodModule = await generateZodSchemas(openapiDoc, { onUnsupported });
		if (zodModule != null) {
			modules.set(MODULE_NAME_ZOD, zodModule);
		}
	}

	const paramsModule = await generateParamTypes(openapiDoc, schemasModule != null);
	if (paramsModule != null) {
		modules.set(MODULE_NAME_PARAMS, paramsModule);
	}

	if (endpointsConfig != null) {
		const { renderEach, renderModule } = endpointsConfig;

		const endpointsModule = await generateEndpoints(
			openapiDoc,
			schemasModule != null,
			paramsModule != null,
			renderEach,
			renderModule
		);

		if (endpointsModule != null) {
			modules.set(MODULE_NAME_ENDPOINTS, endpointsModule);
		}
	}

	if (modules.size > 0) {
		modules.set(MODULE_NAME_BARREL, generateBarrel([...modules.keys()]));
	}

	return modules;
}

function generateBarrel(moduleNames) {
	const exports = moduleNames
		.sort()
		// fork: Zod consts share their names with the types; export them as a namespace.
		.map(name =>
			name === MODULE_NAME_ZOD
				? `export * as zod from './${name}';`
				: `export * from './${name}';`
		)
		.join('\n');

	return `${MODULE_HEADER}\n${exports}\n`;
}
