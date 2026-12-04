// Sends lookups to the native host with the site's repository folder and the editor command.

// Chromium runs this as a service worker, which loads its own dependencies. Firefox loads them from the manifest.
/** @type {any} */ (globalThis).importScripts?.('settings.js')

async function sendToHost(/** @type {object} */ message) {
  try {
    return await browser.runtime.sendNativeMessage('dowser', message)
  } catch (error) {
    // The host reports its own failures as { ok: false }, so a rejection means it did not run.
    throw new HostUnreachable(error instanceof Error ? error.message : String(error))
  }
}

async function handle(/** @type {any} */ request, /** @type {browser.runtime.MessageSender} */ sender) {
  if (request.type === 'chooseFolder') return sendToHost(request)
  if (request.type === 'openOptions') return browser.runtime.openOptionsPage()
  const settings = await loadSettings()
  const site = siteFor(settings, sender.url ?? '')
  if (!site) return { ok: false, error: 'This site is not set up in Dowser.', candidates: [] }
  return sendToHost({ ...request, root: site.root, editor: settings.editor })
}

// Chromium does not accept a returned promise as the reply, so answer through sendResponse.
// A failure travels as { error }, since sendResponse cannot reject.
browser.runtime.onMessage.addListener((request, sender, sendResponse) => {
  handle(request, sender).then(
    (result) => sendResponse({ result }),
    (error) =>
      sendResponse({ error: error instanceof Error ? error.message : String(error), hostUnreachable: error instanceof HostUnreachable }),
  )
  return true
})

// The settings show how to install the host when it does not work.
browser.runtime.onInstalled.addListener(async () => {
  if (await hostProblem()) await browser.runtime.openOptionsPage()
})

// The toolbar button opens the settings, ready to add the current site.
browser.action.onClicked.addListener((tab) => {
  const url = new URL(browser.runtime.getURL('options.html'))
  if (tab.url?.startsWith('http')) url.searchParams.set('origin', new URL(tab.url).origin)
  void browser.tabs.create({ url: url.href })
})
