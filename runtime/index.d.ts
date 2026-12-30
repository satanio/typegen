import type { z } from 'zod';

/** Options every generated function accepts; extend it through the `send` you pass in. */
export interface CallOptions {
	signal?: AbortSignal;
	/** Passed through to `send`; e.g. to skip a global loading indicator. */
	silent?: boolean;
}

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type Body = Record<string, unknown>;

export interface Call<T> {
	method: Method;
	query?: Record<string, string | number | boolean | undefined>;
	body?: Body;
	/** Validates (and strips unknown keys from) the body before anything is sent. */
	requestSchema?: z.ZodType;
	/** Validates the response; without one the call resolves to `undefined`. */
	responseSchema?: z.ZodType<T>;
}

export type Send = (
	url: string,
	method: Method,
	body: Body | undefined,
	options: CallOptions
) => Promise<unknown>;

/** A request body or response that does not match the spec. `cause` is the `ZodError`. */
export declare class ApiValidationError extends Error {
	readonly direction: 'request' | 'response';
	readonly method: Method;
	readonly url: string;
	readonly issues: z.core.$ZodIssue[];
	constructor(
		direction: 'request' | 'response',
		method: Method,
		url: string,
		error: z.ZodError
	);
}

export type ApiCall = <T = void>(
	path: string,
	call: Call<T>,
	options: CallOptions
) => Promise<T>;

export declare function createApiCall(send: Send): ApiCall;
