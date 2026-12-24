// The helpers the isle projection (isle/tsrx) imports, as types only: nothing imports them at run time.
import type { JSX } from './jsx-runtime.mjs';

type Children = { children?: unknown };

export declare function Fragment(props: Children & { key?: unknown }): JSX.Element;
/** A @try with @pending: the block, shown in place of `fallback` once it resolves. */
export declare function Suspense(props: Children & { fallback?: unknown }): JSX.Element;
/** A @try with @catch: `fallback` renders what the block threw. */
export declare function TsrxErrorBoundary(props: Children & { fallback: (error: unknown, reset: () => void) => unknown }): JSX.Element;
export declare function TsrxTryBody(props: Children & Record<string, unknown>): JSX.Element;
type Items<T> = Iterable<T> | ArrayLike<T> | null | undefined;
/** A @for: each item, with its index (`index i`) a number; `empty` renders @empty. */
export declare function map_iterable<T>(items: Items<T>, render: (item: T, index: number) => unknown, key?: unknown, empty?: () => unknown): JSX.Element;
export declare function map_iterable_async<T>(items: AsyncIterable<T> | Items<T>, render: (item: T, index: number) => unknown, key?: unknown, empty?: () => unknown): Promise<JSX.Element>;
