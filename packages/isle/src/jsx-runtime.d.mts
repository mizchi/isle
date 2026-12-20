// JSX types for type-checking .tsrx with `jsxImportSource: "isle"`. Nothing is imported at run time: the isle
// compiler turns markup into HTML strings. Attributes are checked loosely; an `on*` handler takes the event.

type Handler<E extends Event> = (event: E) => unknown;

interface Attributes {
  class?: string | false | null;
  id?: string;
  style?: string;
  'data-veriss'?: string;
  onClick?: Handler<MouseEvent>;
  onDblClick?: Handler<MouseEvent>;
  onInput?: Handler<InputEvent>;
  onChange?: Handler<Event>;
  onSubmit?: Handler<SubmitEvent>;
  onKeyDown?: Handler<KeyboardEvent>;
  onFocusOut?: Handler<FocusEvent>;
  [attribute: string]: unknown;
}

export namespace JSX {
  type Element = unknown;
  interface ElementChildrenAttribute { children: {} }
  interface IntrinsicElements { [tag: string]: Attributes }
}

export declare function jsx(type: unknown, props: unknown): JSX.Element;
export declare function jsxs(type: unknown, props: unknown): JSX.Element;
export declare const Fragment: unique symbol;
