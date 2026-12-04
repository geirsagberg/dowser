// Settings shared by the background script, the content script and the options page.

// Chromium names the extension API chrome. Every context loads this file first.
globalThis.browser ??= /** @type {any} */ (globalThis).chrome

/** Editors offered by name. Any other command can be set in the settings. */
const editorPresets = [
  { name: 'Zed', command: 'zed {file}:{line}:{column}' },
  { name: 'VS Code', command: 'code --goto {file}:{line}:{column}' },
  { name: 'Cursor', command: 'cursor --goto {file}:{line}:{column}' },
]

/** @typedef {{ origin: string, root: string }} Site */
/** @typedef {{ sites: Site[], editor: string, ignored: string[] }} Settings */

/** @returns {Promise<Settings>} */
async function loadSettings() {
  const { settings } = await browser.storage.local.get('settings')
  return { sites: [], editor: '', ignored: [], ...settings }
}

function saveSettings(/** @type {Settings} */ settings) {
  return browser.storage.local.set({ settings })
}

function siteFor(/** @type {Settings} */ settings, /** @type {string} */ url) {
  const origin = new URL(url).origin
  return settings.sites.find((site) => site.origin === origin)
}
