/** A value the browser can change in a handler; read and write it through `.value`. It must be JSON. */
export interface Tracked<T> { value: T }
/** A value computed from tracks, props and constants; it is read-only. */
export interface Derived<T> { readonly value: T }

/** `track(() => expression)` derives a value; `track(value)` holds one. A tracked function is not supported. */
export function track<T>(compute: () => T): Derived<T>;
export function track<T>(value: T): Tracked<T>;
