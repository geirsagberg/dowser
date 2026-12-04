// Sends lookups to the native host with the site's repository folder and the editor command.

browser.runtime.onMessage.addListener(async (request, sender) => {
  if (request.type === 'chooseFolder') return browser.runtime.sendNativeMessage('retext', request)
  const settings = await loadSettings()
  const site = siteFor(settings, sender.url ?? '')
  if (!site) return { ok: false, error: 'This site is not set up in Retext.', candidates: [] }
  return browser.runtime.sendNativeMessage('retext', { ...request, root: site.root, editor: settings.editor })
})

// The toolbar button opens the settings, ready to add the current site.
browser.action.onClicked.addListener((tab) => {
  const url = new URL(browser.runtime.getURL('options.html'))
  if (tab.url?.startsWith('http')) url.searchParams.set('origin', new URL(tab.url).origin)
  void browser.tabs.create({ url: url.href })
})
