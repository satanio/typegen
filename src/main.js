import { mkdir, readFile, writeFile } from 'fs/promises';
import { dirname, resolve } from 'path';
import { pathToFileURL } from 'url';
import { parse } from 'yaml';

import { generateModules } from './modules.js';

const CONFIG_FILENAME = 'typegen.config.mjs';

export async function main() {
	// fork: `typegen path/to/typegen.config.mjs`; relative paths in the config are resolved
	// against the config's directory, not the working directory.
	const configPath = resolve(process.argv[2] ?? CONFIG_FILENAME);
	const configDir = dirname(configPath);
	console.log(`Importing config from ${configPath}`);
	const { default: config } = await import(pathToFileURL(configPath).href);

	if (config.hooks?.before != null) {
		console.log('Running before-hook');
		await config.hooks.before();
	}

	console.log('Loading OpenAPI doc');
	const openapiYaml = await readFile(resolve(configDir, config.inputDoc), 'utf-8');
	const openapiDoc = parse(openapiYaml);

	console.log('Generating modules');
	const modulesMap = await generateModules(openapiDoc, config.endpoints ?? null, {
		zod: config.zod ?? false,
		onUnsupported: message => console.warn(`zod: ${message}`),
	});

	const outputDir = resolve(configDir, config.outputDir);
	await mkdir(outputDir, { recursive: true });
	await Promise.all(
		Array.from(modulesMap, async ([name, content]) => {
			const modulePath = resolve(outputDir, `${name}.ts`);
			console.log(`Writing ${modulePath}`);
			await writeFile(modulePath, content);
		})
	);

	if (config.hooks?.after != null) {
		console.log('Running after-hook');
		await config.hooks.after();
	}
}
