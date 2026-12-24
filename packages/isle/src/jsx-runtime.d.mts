// JSX types for type-checking .tsrx with `jsxImportSource: "isle"`. Nothing is imported at run time: the isle
// compiler turns markup into HTML strings. An HTML element takes the attributes HTML defines, `data-*`, `aria-*` and
// a handler `on<Event>` (any casing: the compiler lowercases the name) for an event of GlobalEventHandlersEventMap;
// any other name is a type error. An element HTMLElementTagNameMap does not list (SVG, MathML, a custom element)
// takes any attribute.

import type { Action } from './server.mjs';

type Value = string | number | boolean | null | undefined;
type Handler<E extends Event> = (event: E) => unknown;
type Events = GlobalEventHandlersEventMap;

// The camel-case spellings of the events whose names are several words; Capitalize gives the rest (and these too).
type Camel = {
  animationcancel: 'AnimationCancel'; animationend: 'AnimationEnd'; animationiteration: 'AnimationIteration'; animationstart: 'AnimationStart';
  auxclick: 'AuxClick'; beforeinput: 'BeforeInput'; beforetoggle: 'BeforeToggle'; canplay: 'CanPlay'; canplaythrough: 'CanPlayThrough';
  compositionend: 'CompositionEnd'; compositionstart: 'CompositionStart'; compositionupdate: 'CompositionUpdate'; contextlost: 'ContextLost';
  contextmenu: 'ContextMenu'; contextrestored: 'ContextRestored'; cuechange: 'CueChange'; dblclick: 'DblClick'; dragend: 'DragEnd';
  dragenter: 'DragEnter'; dragleave: 'DragLeave'; dragover: 'DragOver'; dragstart: 'DragStart'; durationchange: 'DurationChange';
  focusin: 'FocusIn'; focusout: 'FocusOut'; formdata: 'FormData'; gotpointercapture: 'GotPointerCapture'; keydown: 'KeyDown';
  keypress: 'KeyPress'; keyup: 'KeyUp'; loadeddata: 'LoadedData'; loadedmetadata: 'LoadedMetadata'; loadstart: 'LoadStart';
  lostpointercapture: 'LostPointerCapture'; mousedown: 'MouseDown'; mouseenter: 'MouseEnter'; mouseleave: 'MouseLeave';
  mousemove: 'MouseMove'; mouseout: 'MouseOut'; mouseover: 'MouseOver'; mouseup: 'MouseUp'; pointercancel: 'PointerCancel';
  pointerdown: 'PointerDown'; pointerenter: 'PointerEnter'; pointerleave: 'PointerLeave'; pointermove: 'PointerMove';
  pointerout: 'PointerOut'; pointerover: 'PointerOver'; pointerrawupdate: 'PointerRawUpdate'; pointerup: 'PointerUp';
  ratechange: 'RateChange'; scrollend: 'ScrollEnd'; securitypolicyviolation: 'SecurityPolicyViolation'; selectionchange: 'SelectionChange';
  selectstart: 'SelectStart'; timeupdate: 'TimeUpdate'; touchcancel: 'TouchCancel'; touchend: 'TouchEnd'; touchmove: 'TouchMove';
  touchstart: 'TouchStart'; transitioncancel: 'TransitionCancel'; transitionend: 'TransitionEnd'; transitionrun: 'TransitionRun';
  transitionstart: 'TransitionStart'; volumechange: 'VolumeChange'; webkitanimationend: 'WebkitAnimationEnd';
  webkitanimationiteration: 'WebkitAnimationIteration'; webkitanimationstart: 'WebkitAnimationStart'; webkittransitionend: 'WebkitTransitionEnd';
};
type Handlers = { [K in keyof Events & string as `on${Capitalize<K>}`]?: Handler<Events[K]> }
  & { [K in keyof Events & keyof Camel as `on${Camel[K]}`]?: Handler<Events[K]> };

// The attribute names of the HTML standard's index of attributes (global ones included).
type Names =
  | 'abbr' | 'accept' | 'accept-charset' | 'accesskey' | 'action' | 'allow' | 'allowfullscreen' | 'alpha' | 'alt' | 'as' | 'async'
  | 'autocapitalize' | 'autocomplete' | 'autocorrect' | 'autofocus' | 'autoplay' | 'blocking' | 'charset' | 'checked' | 'cite'
  | 'closedby' | 'colorspace' | 'cols' | 'colspan' | 'command' | 'commandfor' | 'content' | 'contenteditable' | 'controls' | 'coords'
  | 'crossorigin' | 'data' | 'datetime' | 'decoding' | 'default' | 'defer' | 'dir' | 'dirname' | 'disabled' | 'download' | 'draggable'
  | 'enctype' | 'enterkeyhint' | 'fetchpriority' | 'for' | 'form' | 'formaction' | 'formenctype' | 'formmethod' | 'formnovalidate'
  | 'formtarget' | 'headers' | 'height' | 'hidden' | 'high' | 'href' | 'hreflang' | 'http-equiv' | 'id' | 'imagesizes' | 'imagesrcset'
  | 'inert' | 'inputmode' | 'integrity' | 'is' | 'ismap' | 'itemid' | 'itemprop' | 'itemref' | 'itemscope' | 'itemtype' | 'kind'
  | 'label' | 'lang' | 'list' | 'loading' | 'loop' | 'low' | 'max' | 'maxlength' | 'media' | 'method' | 'min' | 'minlength'
  | 'multiple' | 'muted' | 'name' | 'nomodule' | 'nonce' | 'novalidate' | 'open' | 'optimum' | 'pattern' | 'ping' | 'placeholder'
  | 'playsinline' | 'popover' | 'popovertarget' | 'popovertargetaction' | 'poster' | 'preload' | 'readonly' | 'referrerpolicy' | 'rel'
  | 'required' | 'reversed' | 'role' | 'rows' | 'rowspan' | 'sandbox' | 'scope' | 'selected' | 'shadowrootclonable'
  | 'shadowrootcustomelementregistry' | 'shadowrootdelegatesfocus' | 'shadowrootmode' | 'shadowrootserializable' | 'shape' | 'size'
  | 'sizes' | 'slot' | 'span' | 'spellcheck' | 'src' | 'srcdoc' | 'srclang' | 'srcset' | 'start' | 'step' | 'style' | 'tabindex'
  | 'target' | 'title' | 'translate' | 'type' | 'usemap' | 'value' | 'width' | 'wrap' | 'writingsuggestions';

type HtmlAttributes = { [N in Exclude<Names, 'action'>]?: Value } & Handlers & {
  // (A form's action may be a server action: it posts to it.)
  action?: Value | Action<any, unknown>;
  class?: string | false | null;
  // (The key of a @for row and the children, in the projection.)
  key?: unknown;
  children?: unknown;
  [data: `data-${string}`]: Value;
  [aria: `aria-${string}`]: Value;
};
type AnyAttributes = { [attribute: string]: unknown };
type HtmlElements = { [Tag in keyof HTMLElementTagNameMap]: HtmlAttributes };

export namespace JSX {
  // (any, not unknown: the @tsrx/react projection checks what @catch renders against ReactNode. Markup is never a
  // value here; the compiler refuses one, E_ISLE_JSX_VALUE.)
  type Element = any;
  interface ElementChildrenAttribute { children: {} }
  interface IntrinsicElements extends HtmlElements { [tag: string]: AnyAttributes }
}

export declare function jsx(type: unknown, props: unknown): JSX.Element;
export declare function jsxs(type: unknown, props: unknown): JSX.Element;
export declare const Fragment: unique symbol;
