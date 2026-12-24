export function Attributes() @{
  <section aria-label="ok" data-veriss="noshift: a" data-isle-reload="keep">
    <button type="button" onClik={() => {}}>Typo in a handler</button>
    <button type="button" onKeydown={event => event.key} onKeyDown={event => event.key}>Either casing</button>
    <label for="x" clas="a">Typo in an attribute</label>
    <input id="x" maxlength={3} autofocus={true} onInput={event => event.target} />
    <form onSubmit={event => event.submitter}></form>
    <svg viewBox="0 0 1 1"><path d="M0 0" stroke-width="1" /></svg>
    <my-widget anything={1}></my-widget>
  </section>
}
