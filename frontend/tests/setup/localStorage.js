/**
 * Vitest setup: guarantee a working `localStorage` for component tests.
 *
 * Node 22.4+ exposes `globalThis.localStorage` as an own property that is
 * `undefined` unless the process was started with `--localstorage-file`.
 * Vitest's `populateGlobal` only installs a happy-dom global when the key is
 * *not* already present on the Node global (`k in global`), so happy-dom's
 * Storage never lands on `window.localStorage` there and component tests fail
 * with `Cannot read properties of undefined (reading 'clear')`.
 *
 * On Node 20 (CI) `localStorage` does not exist at all, so vitest installs the
 * happy-dom Storage and this file is a no-op. Defining the property only when
 * it is missing keeps both runtimes on the same, real DOM storage semantics
 * instead of a hand-rolled mock.
 */
if (typeof globalThis.localStorage === 'undefined') {
  const { Window } = await import('happy-dom')
  const { localStorage } = new Window({ url: 'http://localhost:3000' })
  Object.defineProperty(globalThis, 'localStorage', {
    value: localStorage,
    writable: true,
    configurable: true,
  })
}
