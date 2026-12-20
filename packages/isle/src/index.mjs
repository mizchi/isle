// `track` is compiled away: the compiler reads `track(…)` in a setup and never emits a call to it. Reaching this
// function means a module was not compiled by isle.
export function track() {
  throw new Error('isle: `track` is read by the compiler; compile this module with the isle Vite plugin.');
}
