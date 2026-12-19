/*! Offline previews include Three.js r164 (MIT). See THREE-LICENSE.txt. */
// Bundle once. Only the active page creates a WebGL context.
const actor = document.currentScript.dataset.actor
if (actor === 'misa-v4') {
  import('./misa-v4/main.js')
} else if (actor === 'monkey-v3') {
  import('./monkey-v3/main.js')
} else {
  throw new Error('Unknown character preview')
}
