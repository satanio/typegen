// Tests for the fork's fixes, the Zod generator, the client renderer and the runtime.
// Run: `npm test` (Node >= 22.18, which runs the generated TypeScript directly).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

import { createClientRenderer } from '../src/client.js';
import { generateType } from '../src/common.js';
import { generateModules } from '../src/modules.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '.out');
const fixture = parse(readFileSync(join(here, 'fixtures/x-brand.yaml'), 'utf-8'));

const endpointInputs = [];
const unsupported = [];
const modules = await generateModules(
	fixture,
	{
		renderEach: input => {
			endpointInputs.push(input);
			return `'${input.method} ${input.path}': { path: ${input.pathType}; response: ${input.responseType} };`;
		},
		renderModule: ({ content }) => `export type Endpoints = { ${content} };`,
	},
	{ zod: true, onUnsupported: message => unsupported.push(message) }
);

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
for (const [name, content] of modules) {
	writeFileSync(join(outDir, `${name}.ts`), content);
}

// Second run with the real client renderer. Node runs the output directly (type stripping),
// so relative imports get their `.ts` extension; vue-query and the runtime binding are swapped
// for test stand-ins in fixtures/client (over the package's real runtime).
const clientDir = join(here, '.out-client');
const clientModules = await generateModules(
	fixture,
	createClientRenderer({
		runtimeModule: './runtime',
		queryModule: './query',
	}),
	{ zod: true }
);
rmSync(clientDir, { recursive: true, force: true });
cpSync(join(here, 'fixtures/client'), clientDir, { recursive: true });
for (const [name, content] of clientModules) {
	writeFileSync(
		join(clientDir, `${name}.ts`),
		content.replace(/from '(\.\/[\w-]+)'/g, "from '$1.ts'")
	);
}

const endpoint = (method, path) =>
	endpointInputs.find(e => e.method === method && e.path === path);

test('properties not listed in required are optional', () => {
	assert.equal(
		generateType({
			type: 'object',
			required: ['a'],
			properties: { a: { type: 'string' }, b: { type: 'string' } },
		}),
		"{ 'a': string; 'b'?: string; }"
	);
});

test('an enum without a type is typed by its values', () => {
	assert.equal(generateType({ enum: ['view', 'edit'] }), '("view" | "edit")');
	assert.equal(generateType({ enum: [1, 2] }), '(1 | 2)');
});

test('x-brand produces a namespaced Brand type', () => {
	assert.equal(
		generateType({ type: 'string', 'x-brand': 'LineId' }, 's'),
		"s.Brand<string, 'LineId'>"
	);
	assert.equal(
		generateType({ type: 'string', nullable: true, 'x-brand': 'LineId' }),
		"(Brand<string, 'LineId'> | null)"
	);
});

test('a parent required list applies to inline allOf members', () => {
	assert.equal(
		generateType({
			required: ['m'],
			allOf: [
				{ $ref: '#/components/schemas/Base' },
				{ type: 'object', properties: { m: { type: 'string' } } },
			],
		}),
		"(Base & { 'm': string; })"
	);
});

test('the response type comes from the first 2xx, so creates (201) are typed', () => {
	const create = endpoint('post', '/api/production-lines');
	assert.equal(create.successStatus, '201');
	assert.equal(create.responseType, 's.CreateProductionLineResponse');
	assert.equal(create.responseSchemaName, 'CreateProductionLineResponse');
	assert.equal(create.bodyReturned, true);

	const remove = endpoint('delete', '/api/production-lines/{id}');
	assert.equal(remove.successStatus, '200');
	assert.equal(remove.requestSchemaName, null);
	assert.equal(create.requestSchemaName, 'CreateProductionLineRequest');
	assert.equal(remove.bodyReturned, false);
});

test('path-level parameters survive when components.parameters exists', () => {
	const get = endpoint('get', '/api/production-lines/{id}');
	assert.deepEqual(get.pathParams, [
		{ name: 'id', type: "s.Brand<string, 'ProductionLineId'>" },
	]);
	assert.equal(get.pathType, "`/api/production-lines/${s.Brand<string, 'ProductionLineId'>}`");
});

test('query param names are kept whole, $ref params resolved, no added null', () => {
	const params = modules.get('params');
	assert.match(params, /stock_type\?: 'line' \| 'shelves';/);
	assert.match(params, /offset\?: number;/);
	assert.doesNotMatch(params, /null/);
	assert.doesNotMatch(params, /import/, 'no unused schemas import');
});

test('the barrel exports Zod schemas as a namespace (names clash with types)', () => {
	assert.match(modules.get('index'), /export \* as zod from '\.\/zod';/);
});

test('zod: cyclic schemas are lazy, declarations ordered by dependency', () => {
	const zod = modules.get('zod');
	assert.match(zod, /z\.lazy\(\(\) => (Machine|LineRef)\)/);
	const position = name => zod.indexOf(`export const ${name}:`);
	assert.ok(position('ProductionLine') < position('ProductionLineDetail'));
	assert.ok(position('ProductionLine') < position('GetProductionLinesResponse'));
	assert.deepEqual(unsupported, []);
});

test('generated output type-checks, brands do not mix (tsc)', () => {
	const tsc = join(here, '../node_modules/.bin/tsc');
	try {
		execFileSync(tsc, ['-p', join(here, 'fixtures/tsconfig.json')], { stdio: 'pipe' });
	} catch (error) {
		assert.fail(error.stdout.toString());
	}
});

test('zod: response validation parses, brands and rejects', async () => {
	const zs = await import(join(outDir, 'zod.ts'));
	const line = {
		id: '0193e5a2-7c1d-7b3e-9f00-2a4b6c8d0e1f',
		name: 'Line 1',
		warehouseId: null,
		status: 'active',
		privileges: ['view'],
		createdAt: '2026-12-29T18:00:00+01:00',
		unknownField: 'dropped',
	};

	const parsed = zs.ProductionLine.parse(line);
	assert.equal(parsed.id, line.id);
	assert.equal('unknownField' in parsed, false);

	assert.deepEqual(
		zs.ProductionLineDetail.parse({
			...line,
			machines: [{ id: 'm1', line: { id: line.id, machines: [] } }],
		}).machines[0].line.id,
		line.id
	);

	assert.throws(() => zs.ProductionLine.parse({ ...line, id: 'not-a-uuid' }));
	assert.throws(() => zs.ProductionLine.parse({ ...line, privileges: ['delete'] }));
	assert.throws(() => zs.ProductionLineDetail.parse(line), 'allOf parent required');
});

test('client: GET gets query options, every other method mutation options', () => {
	const client = clientModules.get('endpoints');
	assert.match(client, /export function getProductionLineQueryOptions\(/);
	assert.match(client, /export function getProductionLinesQueryOptions\(/);
	for (const name of ['createProductionLine', 'updateProductionLine', 'deleteProductionLine']) {
		assert.match(client, new RegExp(`export function ${name}MutationOptions\\(`));
		assert.doesNotMatch(client, new RegExp(`${name}QueryOptions`));
	}
	assert.doesNotMatch(client, /getProductionLines?MutationOptions/);
	// Request schema only where there is a $ref'd body, response schema only for a $ref'd 2xx body.
	assert.match(client, /method: 'POST', body: args\.body, requestSchema: zs\.CreateProductionLineRequest, responseSchema: zs\.CreateProductionLineResponse/);
	assert.match(client, /method: 'DELETE' \}/);
});

test('client: mutation options send typed variables through request and response validation', async () => {
	const api = await import(join(clientDir, 'endpoints.ts'));
	const { sent, transport } = await import(join(clientDir, 'runtime.ts'));
	sent.length = 0;

	const create = api.createProductionLineMutationOptions();
	assert.deepEqual(create.mutationKey, ['createProductionLine']);

	const created = '0193e5a2-7c1d-7b3e-9f00-2a4b6c8d0e1f';
	transport.nextResponse = { id: created, extra: 'dropped' };
	const result = await create.mutationFn({ body: { name: 'Line 1', warehouseId: null, stray: 'x' } });

	assert.deepEqual(result, { id: created });
	assert.deepEqual(sent, [
		{
			url: '/api/production-lines',
			method: 'POST',
			body: { name: 'Line 1', warehouseId: null },
			signal: undefined,
		},
	]);

	transport.nextResponse = undefined;
	const updated = await api
		.updateProductionLineMutationOptions()
		.mutationFn({ path: { id: 'a/b' }, body: { name: 'Line 2' } });
	assert.equal(updated, undefined, 'a 204 resolves to undefined');
	assert.equal(sent[1].url, '/api/production-lines/a%2Fb');
	assert.equal(sent[1].method, 'PUT');

	await api.deleteProductionLineMutationOptions().mutationFn({ path: { id: created } });
	assert.deepEqual(sent[2], {
		url: `/api/production-lines/${created}`,
		method: 'DELETE',
		body: undefined,
		signal: undefined,
	});
});

test('client: an invalid request body is rejected before anything is sent', async () => {
	const api = await import(join(clientDir, 'endpoints.ts'));
	const { sent, ApiValidationError } = await import(join(clientDir, 'runtime.ts'));
	sent.length = 0;

	await assert.rejects(
		api.createProductionLineMutationOptions().mutationFn({ body: { warehouseId: 42 } }),
		error => {
			assert.ok(error instanceof ApiValidationError);
			assert.equal(error.direction, 'request');
			assert.equal(error.method, 'POST');
			assert.deepEqual(
				error.issues.map(issue => issue.path.join('.')).sort(),
				['name', 'warehouseId']
			);
			return true;
		}
	);
	assert.deepEqual(sent, []);
});

test('client: an invalid response is rejected after the call', async () => {
	const api = await import(join(clientDir, 'endpoints.ts'));
	const { sent, transport, ApiValidationError } = await import(join(clientDir, 'runtime.ts'));
	sent.length = 0;
	transport.nextResponse = { id: 'not-a-uuid' };

	await assert.rejects(
		api.createProductionLine({ body: { name: 'Line 1' } }),
		error => error instanceof ApiValidationError && error.direction === 'response'
	);
	assert.equal(sent.length, 1);
});

test('client: query options key by operation and args, pass the signal and the query', async () => {
	const api = await import(join(clientDir, 'endpoints.ts'));
	const { sent, transport } = await import(join(clientDir, 'runtime.ts'));
	sent.length = 0;
	transport.nextResponse = { items: [], total: 0 };

	const args = { query: { stock_type: 'line', offset: undefined, limit: 10 } };
	const options = api.getProductionLinesQueryOptions(args);
	assert.deepEqual(options.queryKey, ['getProductionLines', args]);

	const signal = new AbortController().signal;
	assert.deepEqual(await options.queryFn({ signal }), { items: [], total: 0 });
	assert.equal(sent[0].url, '/api/production-lines?stock_type=line&limit=10');
	assert.equal(sent[0].signal, signal);
});
