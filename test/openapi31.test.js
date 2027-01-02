// OpenAPI 3.1 support: the same generators, fed through src/normalize.js.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

import { generateModules } from '../src/modules.js';
import { normalizeOpenapiDoc } from '../src/normalize.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '.out-31');
const fixture = parse(readFileSync(join(here, 'fixtures/openapi31.yaml'), 'utf-8'));

const endpoints = [];
const unsupported = [];
const modules = await generateModules(
	fixture,
	{
		renderEach: input => {
			endpoints.push(input);
			return `'${input.operationId}': { request: ${input.requestType}; response: ${input.responseType} };`;
		},
		renderModule: ({ content }) => `export type Operations = { ${content} };`,
	},
	{ zod: true, onUnsupported: message => unsupported.push(message) }
);

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
for (const [name, content] of modules) {
	writeFileSync(join(outDir, `${name}.ts`), content);
}

const schemas = modules.get('schemas');

test('type arrays with null become nullable', () => {
	assert.match(schemas, /note: string \| null;/);
});

test('const becomes a one-value enum', () => {
	assert.match(schemas, /kind: 'order';/);
});

test('oneOf / anyOf with type null are nullable unions', () => {
	assert.match(schemas, /customer: Customer \| null;/);
	assert.match(schemas, /shipping\?: Address \| null;/);
});

test('prefixItems is a tuple, several types are a union', () => {
	assert.match(schemas, /position: \[number, number\];/);
	assert.match(schemas, /quantity: number \| string;/);
});

test('examples are data and are not rewritten', () => {
	const normalized = normalizeOpenapiDoc(fixture);
	assert.deepEqual(normalized.components.schemas.Order.properties.example.example, {
		type: ['not', 'a', 'schema'],
	});
});

test('an octet-stream body without format: binary is a Blob', () => {
	const upload = endpoints.find(e => e.operationId === 'uploadAttachment');
	assert.equal(upload.requestType, 'Blob');
	assert.equal(upload.successStatus, '204');
});

test('3.1 output type-checks and the Zod schemas agree with the types (tsc)', () => {
	assert.deepEqual(unsupported, []);
	const tsc = join(here, '../node_modules/.bin/tsc');
	execFileSync(tsc, ['-p', join(here, 'fixtures/tsconfig.31.json')], { stdio: 'pipe' });
});

test('3.1 Zod schemas validate', async () => {
	const zs = await import(join(outDir, 'zod.ts'));
	const order = {
		id: '0193e5a2-7c1d-7b3e-9f00-2a4b6c8d0e1f',
		kind: 'order',
		note: null,
		customer: null,
		shipping: { city: 'Brno' },
		position: [1, 2],
		tags: [],
		quantity: '3',
	};
	assert.deepEqual(zs.Order.parse(order).shipping, { city: 'Brno' });
	assert.throws(() => zs.Order.parse({ ...order, kind: 'invoice' }));
	assert.throws(() => zs.Order.parse({ ...order, position: [1, 2, 3] }));
	assert.throws(() => zs.Order.parse({ ...order, note: 5 }));
});
