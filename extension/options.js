// Edits the settings. Every change is saved straight away.

const sitesList = /** @type {HTMLUListElement} */ (document.getElementById('sites'))
const rowTemplate = /** @type {HTMLTemplateElement} */ (document.getElementById('site-row'))
const preset = /** @type {HTMLSelectElement} */ (document.getElementById('editor-preset'))
const customEditor = /** @type {HTMLDivElement} */ (document.getElementById('custom-editor'))
const command = /** @type {HTMLInputElement} */ (document.getElementById('editor-command'))
const statusLine = /** @type {HTMLParagraphElement} */ (document.getElementById("status"))
const hostSection = /** @type {HTMLElement} */ (document.getElementById('host'))
const hostProblemLine = /** @type {HTMLParagraphElement} */ (document.getElementById('host-problem'))
const checkHostButton = /** @type {HTMLButtonElement} */ (document.getElementById('check-host'))

/** Shows how to install the host while it does not work. */
async function checkHost() {
  const problem = await hostProblem()
  hostSection.hidden = !problem
  hostProblemLine.textContent = problem ?? ''
  return !problem
}

checkHostButton.addEventListener('click', async () => {
  if (await checkHost()) statusLine.textContent = 'The host works'
})
void checkHost()

/** The address as an origin, or null if it is not a valid web address. */
function toOrigin(/** @type {string} */ value) {
  try {
    const url = new URL(value.trim())
    return url.protocol.startsWith('http') ? url.origin : null
  } catch {
    return null
  }
}

const field = (/** @type {Element} */ row, /** @type {string} */ name) => /** @type {HTMLInputElement} */ (row.querySelector(`[name="${name}"]`))

async function save() {
  /** @type {Site[]} */
  const sites = []
  for (const row of sitesList.children) {
    const originInput = field(row, 'origin')
    const origin = toOrigin(originInput.value)
    const root = field(row, 'root').value.trim()
    originInput.setAttribute('aria-invalid', String(Boolean(originInput.value.trim()) && !origin))
    if (origin && root) sites.push({ origin, root })
  }
  const editor = preset.value === 'custom' ? command.value.trim() : preset.value
  await saveSettings({ ...(await loadSettings()), sites, editor })
  statusLine.textContent = 'Saved'
}

function addRow(/** @type {Partial<Site>} */ site = {}) {
  const row = /** @type {HTMLLIElement} */ (/** @type {DocumentFragment} */ (rowTemplate.content.cloneNode(true)).firstElementChild)
  field(row, 'origin').value = site.origin ?? ''
  field(row, 'root').value = site.root ?? ''
  row.addEventListener('change', () => void save())
  field(row, 'remove').addEventListener('click', () => {
    row.remove()
    void save()
  })
  field(row, 'choose').addEventListener('click', async () => {
    statusLine.textContent = 'Choose a folder in the dialog…'
    try {
      const { path } = await browser.runtime.sendNativeMessage('dowser', { type: 'chooseFolder' })
      if (path) field(row, 'root').value = path
      await save()
    } catch {
      statusLine.textContent = ''
      await checkHost()
      hostSection.scrollIntoView()
    }
  })
  sitesList.append(row)
  return row
}

preset.lastElementChild?.before(...editorPresets.map(({ name, command }) => new Option(name, command)))

function showEditor(/** @type {string} */ editor) {
  const isPreset = [...preset.options].some((option) => option.value === editor && editor !== 'custom')
  preset.value = isPreset ? editor : 'custom'
  command.value = isPreset ? '' : editor
  customEditor.hidden = preset.value !== 'custom'
}

preset.addEventListener('change', () => {
  customEditor.hidden = preset.value !== 'custom'
  if (preset.value === 'custom') command.focus()
  void save()
})
command.addEventListener('change', () => void save())
const addSite = /** @type {HTMLButtonElement} */ (document.getElementById('add-site'))
addSite.addEventListener('click', () => field(addRow(), 'origin').focus())

void loadSettings().then((settings) => {
  for (const site of settings.sites) addRow(site)
  showEditor(settings.editor)

  // Opened from the toolbar on a site that is not set up yet: start a row for it.
  const origin = new URLSearchParams(location.search).get('origin')
  if (origin && !settings.sites.some((site) => site.origin === origin)) field(addRow({ origin }), 'choose').focus()
})
