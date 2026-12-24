/** optional: left out or empty is undefined. multiple: every value of the name, as a list (minItems, maxItems). */
type Presence = { optional?: boolean; multiple?: false; minItems?: never; maxItems?: never } | { optional?: false; multiple: true; minItems?: number; maxItems?: number };
export type StringField = { type: 'string'; minLength?: number; maxLength?: number; pattern?: string; format?: 'email' } & Presence;
export type NumberField = { type: 'number'; min?: number; max?: number; integer?: boolean } & Presence;
export type BooleanField = { type: 'boolean' };
export type Field = StringField | NumberField | BooleanField;
export type Schema = Record<string, Field>;
type Scalar<F> = F extends { type: 'string' } ? string : F extends { type: 'number' } ? number : boolean;
export type Infer<S extends Schema> = {
  [K in keyof S]: S[K] extends { multiple: true } ? Scalar<S[K]>[] : S[K] extends { optional: true } ? Scalar<S[K]> | undefined : Scalar<S[K]>;
};
export type Issue = { field: string; code: string; message?: string };
export type ActionResult<R> = { ok: true; value: R } | { ok: false; issues: Issue[] } | { ok: false; error: string };
/**
 * What the server gives each action beside the request (createActionHandler's context, the Vite plugin's actionContext).
 * Declare its members where they are made: `declare module 'isle/server' { interface ActionContext { user?: User } }`.
 */
export interface ActionContext {}
declare const denied: unique symbol;
declare const refused: unique symbol;
export type Denied = { readonly [denied]: 'unauthenticated' | 'forbidden' };
export type Invalid = { readonly [refused]: Issue[] };
/** Refuses the request: 401 to one not signed in, 403 (the default) to one not allowed. */
export function deny(reason?: 'unauthenticated' | 'forbidden'): Denied;
/** Refuses an input the action checked itself, as the schema's issues are refused (422). */
export function invalid(issues: Issue[]): Invalid;
/** In a .tsrx handler an action is called with the form (or its data) and answers its result. */
export interface Action<S extends Schema, R> {
  (input: FormData | HTMLFormElement | Partial<Infer<S>>): Promise<ActionResult<R>>;
  readonly schema: S;
}
export function action<const S extends Schema, R>(schema: S, run: (input: Infer<S>, context: ActionContext & { request: Request }) => Promise<R | Denied | Invalid> | R | Denied | Invalid): Action<S, R>;
export function isAction(value: unknown): boolean;
export function decode<S extends Schema>(schema: S, form: FormData): { ok: true; value: Infer<S> } | { ok: false; issues: Issue[] };
export function handleAction(request: Request, found: Action<Schema, unknown> | undefined, context?: ActionContext | ((request: Request) => ActionContext | Promise<ActionContext>), labels?: Record<string, string>): Promise<Response>;
export const ACTION_PATH: '/__isle/action/';
/** Answers a post to `ACTION_PATH<id>` with the action of that id; `undefined` for any other path. */
export function createActionHandler(actions: Record<string, Action<any, unknown>>, options?: { context?: (request: Request) => ActionContext | Promise<ActionContext>; labels?: Record<string, Record<string, string>> }): (request: Request) => Promise<Response | undefined>;
