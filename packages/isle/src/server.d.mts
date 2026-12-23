export type StringField = { type: 'string'; minLength?: number; maxLength?: number; pattern?: string; format?: 'email' };
export type NumberField = { type: 'number'; min?: number; max?: number; integer?: boolean };
export type BooleanField = { type: 'boolean' };
export type Field = StringField | NumberField | BooleanField;
export type Schema = Record<string, Field>;
export type Infer<S extends Schema> = {
  [K in keyof S]: S[K] extends { type: 'string' } ? string : S[K] extends { type: 'number' } ? number : boolean;
};
export type Issue = { field: string; code: string };
export type ActionResult<R> = { ok: true; value: R } | { ok: false; issues: Issue[] } | { ok: false; error: string };
/** In a .tsrx handler an action is called with the form (or its data) and answers its result. */
export interface Action<S extends Schema, R> {
  (input: FormData | HTMLFormElement | Partial<Infer<S>>): Promise<ActionResult<R>>;
  readonly schema: S;
}
export function action<const S extends Schema, R>(schema: S, run: (input: Infer<S>, context: { request: Request }) => Promise<R> | R): Action<S, R>;
export function isAction(value: unknown): boolean;
export function decode<S extends Schema>(schema: S, form: FormData): { ok: true; value: Infer<S> } | { ok: false; issues: Issue[] };
export function handleAction(request: Request, found: Action<Schema, unknown> | undefined): Promise<Response>;
export const ACTION_PATH: '/__isle/action/';
/** Answers a post to `ACTION_PATH<id>` with the action of that id; `undefined` for any other path. */
export function createActionHandler(actions: Record<string, Action<any, unknown>>): (request: Request) => Promise<Response | undefined>;
