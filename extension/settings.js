// Settings shared by the background script, the content script and the options page.

// Chromium names the extension API chrome. Every context loads this file first.
globalThis.browser ??= /** @type {any} */ (globalThis).chrome

/**
 * Editors offered by name. Any other command can be set in the settings. Given the folder too,
 * each editor opens the file in the window that has the folder open, or opens it as the project.
 */
const editorPresets = [
  { name: 'Zed', command: 'zed {root} {file}:{line}:{column}' },
  { name: 'VS Code', command: 'code {root} --goto {file}:{line}:{column}' },
  // JetBrains counts columns from 0, so these open at the start of the line.
  { name: 'IntelliJ IDEA', command: 'idea {root} --line {line} {file}' },
  { name: 'Rider', command: 'rider {root} --line {line} {file}' },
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

/** The host could not be started or did not reply, so it needs installing. */
class HostUnreachable extends Error {}

/**
 * Why the native host does not work, or null when it answers. The host reports its own failures
 * as { ok: false }, so a rejection means it is not installed or could not start.
 * @returns {Promise<string | null>}
 */
async function hostProblem() {
  try {
    const reply = await browser.runtime.sendNativeMessage('dowser', { type: 'ping' })
    // A host from before the ping message fails it, and needs updating.
    return reply?.ok ? null : 'The host is out of date.'
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

function siteFor(/** @type {Settings} */ settings, /** @type {string} */ url) {
  const origin = new URL(url).origin
  return settings.sites.find((site) => site.origin === origin)
}
