// Settings shared by the background script, the content script and the options page.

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
