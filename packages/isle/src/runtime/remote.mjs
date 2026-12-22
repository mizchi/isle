// isle/remote: what a handler calls in place of a server action. The Vite plugin gives a .tsrx module's handlers this
// stub for each action they import (`?isle=action`), so the action's module never reaches the browser.

/**
 * @param {string} id the action's id, as the server knows it (/__isle/action/<id>)
 * @returns {(input: FormData | HTMLFormElement | Record<string, string | number | boolean>) => Promise<object>}
 */
export function remote(id) {
  return async input => {
    let response;
    try {
      response = await fetch(`/__isle/action/${encodeURIComponent(id)}`, { method: 'POST', body: formOf(input), headers: { accept: 'application/json' } });
    } catch {
      return { ok: false, error: 'network' };
    }
    if (!(response.headers.get('content-type') ?? '').includes('application/json')) return { ok: false, error: `http ${response.status}` };
    return response.json();
  };
}

// A record goes as a form posts it: a checkbox's false is left out, as an unchecked box is.
function formOf(input) {
  if (input instanceof FormData) return input;
  if (typeof HTMLFormElement !== 'undefined' && input instanceof HTMLFormElement) return new FormData(input);
  const form = new FormData();
  for (const [name, value] of Object.entries(input ?? {})) {
    if (value === false || value == null) continue;
    form.append(name, value === true ? 'on' : String(value));
  }
  return form;
}
