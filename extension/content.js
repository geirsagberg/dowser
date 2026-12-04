// Hold Option to highlight the text under the pointer, and Option-click to open it in the editor.
// When the pointer is over marked text, only the marked text is used.
// On a site that is not set up, Option-click offers to choose its source folder.

const collapse = (/** @type {string} */ text) => text.replace(/\s+/g, ' ').trim()

const contains = (/** @type {Range} */ range, /** @type {number} */ x, /** @type {number} */ y) =>
  [...range.getClientRects()].some((rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom)

/** Finds the text node under a point, including inside buttons and links. */
function textNodeAt(/** @type {number} */ x, /** @type {number} */ y) {
  const caret = document.caretPositionFromPoint(x, y)
  if (caret?.offsetNode.nodeType === Node.TEXT_NODE && collapse(caret.offsetNode.textContent ?? '')) return /** @type {Text} */ (caret.offsetNode)

  const element = document.elementFromPoint(x, y)
  if (!element) return null
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!collapse(node.textContent ?? '')) continue
    range.selectNodeContents(node)
    if (contains(range, x, y)) return /** @type {Text} */ (node)
  }
  return null
}

/** The marked text when the point is over it, or else the text node under the point. */
function rangeAt(/** @type {number} */ x, /** @type {number} */ y) {
  const selection = getSelection()
  if (selection && !selection.isCollapsed && selection.rangeCount) {
    const range = selection.getRangeAt(0)
    if (collapse(range.toString()) && contains(range, x, y)) return range
  }
  const node = textNodeAt(x, y)
  if (!node) return null
  const range = document.createRange()
  range.selectNodeContents(node)
  return range
}

/**
 * The text to look for, with the pointed-at part as [start, end). Marked text within one text node
 * keeps the rest of the node around it, which helps tell equal matches apart.
 */
function textFor(/** @type {Range} */ range) {
  const node = range.startContainer
  if (node !== range.endContainer || !(node instanceof Text)) {
    const text = collapse(range.toString())
    return { text, start: 0, end: text.length }
  }
  const text = collapse(node.data)
  const offset = (/** @type {number} */ index) => Math.min(text.length, node.data.slice(0, index).replace(/\s+/g, ' ').trimStart().length)
  let start = offset(range.startOffset)
  let end = offset(range.endOffset)
  while (text[start] === ' ') start++
  while (text[end - 1] === ' ') end--
  return { text, start, end }
}

/**
 * Clues that help choose between equal matches: markup of the element and its parent,
 * and other text shown near it, which tends to live in the same file.
 */
function contextFor(/** @type {Range} */ range, /** @type {string} */ own) {
  const container = range.commonAncestorContainer
  const element = container instanceof Element ? container : container.parentElement
  const markup = new Set()
  for (let el = element, depth = 0; el && depth < 2; el = el.parentElement, depth++) {
    markup.add(`<${el.localName}`)
    for (const name of el.classList) markup.add(name)
    for (const { name, value } of el.attributes) if (name !== 'class' && name !== 'style' && value) markup.add(`${name}="${value}"`)
  }

  const nearby = new Set()
  for (let el = element, depth = 0; el && depth < 6 && nearby.size < 8; el = el.parentElement, depth++) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let text = walker.nextNode(); text && nearby.size < 15; text = walker.nextNode()) {
      if (text.parentElement?.closest('script, style, noscript, template')) continue
      const value = collapse(text.textContent ?? '')
      if (value.length >= 3 && value.length <= 80 && value !== own) nearby.add(value)
    }
  }
  return { markup: [...markup], nearby: [...nearby] }
}

/** Builds the overlay on first use, so it never interferes with the page's hydration. */
function createUi() {
  // A built-in element as host, so the page cannot define it and reach the closed shadow root.
  const root = document.createElement('div')
  const shadow = root.attachShadow({ mode: 'closed' })
  shadow.innerHTML = `
    <style>
      output, form {
        position: fixed; z-index: 2147483647; right: 16px; bottom: 16px; max-width: 480px;
        box-sizing: border-box; margin: 0; white-space: pre-wrap;
        font: 14px/1.4 system-ui, sans-serif; color: #111; background: #fff;
        border: 2px solid #2563eb; border-radius: 6px; padding: 6px 8px;
        box-shadow: 0 4px 16px rgb(0 0 0 / 0.2);
      }
      output.error { border-color: #dc2626; }
      form { display: grid; gap: 8px; padding: 10px 12px; }
      p { margin: 0; }
      div { display: flex; gap: 8px; }
      button {
        font: inherit; padding: 4px 10px; border-radius: 4px; cursor: pointer;
        border: 1px solid #d6d3d1; background: #f5f5f4; color: #111;
      }
      button[value="choose"], button[value="install"] { border-color: #2563eb; background: #2563eb; color: #fff; }
      [hidden] { display: none; }
    </style>
    <output hidden></output>
    <form class="set-up" method="dialog" hidden>
      <p>Open text from ${location.host} in your editor?</p>
      <div>
        <button value="choose">Choose source folder…</button>
        <button value="ignore">Not on this site</button>
      </div>
    </form>
    <form class="editor" method="dialog" hidden>
      <p></p>
      <div></div>
    </form>
    <form class="host" method="dialog" hidden>
      <p>Dowser's host is not installed on this computer, or does not work.</p>
      <div><button value="install">How to install</button></div>
    </form>
  `
  document.body.append(root)
  return {
    root,
    output: /** @type {HTMLOutputElement} */ (shadow.querySelector('output')),
    setUpForm: /** @type {HTMLFormElement} */ (shadow.querySelector('form.set-up')),
    editorForm: /** @type {HTMLFormElement} */ (shadow.querySelector('form.editor')),
    hostForm: /** @type {HTMLFormElement} */ (shadow.querySelector('form.host')),
  }
}

/** @type {ReturnType<typeof createUi> | null} */
let ui = null
/** @type {number | undefined} */
let toastTimer

function hideForms() {
  if (!ui) return
  ui.setUpForm.hidden = true
  ui.editorForm.hidden = true
  ui.hostForm.hidden = true
}

function toast(/** @type {string} */ message, /** @type {boolean} */ isError) {
  const { output } = (ui ??= createUi())
  output.textContent = message
  output.className = isError ? 'error' : ''
  output.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (output.hidden = true), isError ? 10000 : 4000)
}

function describe(/** @type {any} */ result) {
  const where = (/** @type {any} */ l) => `${l.path}:${l.line}`
  if (!result.ok) return [result.error, ...result.candidates.map(where)].join('\n')
  if (result.chosenByModel) return `Probably in ${where(result.location)}\nPicked by the on-device model.`
  return `Found in ${where(result.location)}`
}

/** Sends a message to the background script, which replies with { result } or { error }. */
async function ask(/** @type {object} */ message) {
  const reply = await browser.runtime.sendMessage(message)
  if ('error' in reply) throw reply.hostUnreachable ? new HostUnreachable(reply.error) : new Error(reply.error)
  return reply.result
}

function fail(/** @type {unknown} */ error) {
  if (error instanceof HostUnreachable) offerInstall()
  else toast(`Dowser host failed: ${error instanceof Error ? error.message : error}`, true)
}

/** Offers the settings, which show how to install the host. */
function offerInstall() {
  const { output, hostForm: form } = (ui ??= createUi())
  output.hidden = true
  form.hidden = false
  form.querySelector('button')?.focus()
  form.onsubmit = (event) => {
    event.preventDefault()
    form.hidden = true
    void ask({ type: 'openOptions' })
  }
}

async function open(/** @type {Range} */ range) {
  const { text, start, end } = textFor(range)
  try {
    const context = contextFor(range, text)
    const result = await ask({ type: 'find', url: location.href, text, start, end, context })
    if (result.ok && !(await loadSettings()).editor) offerEditor(range, describe(result))
    else toast(describe(result), !result.ok)
  } catch (error) {
    fail(error)
  }
}

/** Shows where the text is and asks which editor to open it in. */
function offerEditor(/** @type {Range} */ range, /** @type {string} */ message) {
  const { output, editorForm: form } = (ui ??= createUi())
  const text = /** @type {HTMLParagraphElement} */ (form.querySelector('p'))
  const choices = /** @type {HTMLDivElement} */ (form.querySelector('div'))
  const button = (/** @type {string} */ label, /** @type {string} */ value) => Object.assign(document.createElement('button'), { textContent: label, value })
  output.hidden = true
  text.textContent = `${message}\nOpen it in:`
  // Buttons carry an index, never a command, so nothing in the page can choose what runs.
  choices.replaceChildren(...editorPresets.map(({ name }, index) => button(name, String(index))), button('Other…', 'other'))
  form.hidden = false
  form.onsubmit = async (event) => {
    event.preventDefault()
    form.hidden = true
    const choice = event.submitter?.getAttribute('value')
    if (!choice) return
    try {
      if (choice === 'other') return await ask({ type: 'openOptions' })
      const editor = editorPresets[Number(choice)]?.command
      if (!editor) return
      await saveSettings({ ...(await loadSettings()), editor })
      await open(range)
    } catch (error) {
      fail(error)
    }
  }
}

/** Asks for the site's source folder, then opens the text. Or stops asking on this site. */
function offerSetUp(/** @type {Range} */ range) {
  const { setUpForm: form } = (ui ??= createUi())
  form.hidden = false
  form.querySelector('button')?.focus()
  form.onsubmit = async (event) => {
    event.preventDefault()
    form.hidden = true
    const settings = await loadSettings()
    const origin = location.origin
    if (event.submitter?.getAttribute('value') === 'ignore') {
      await saveSettings({ ...settings, ignored: [...settings.ignored, origin] })
      return
    }
    try {
      const { path } = await ask({ type: 'chooseFolder' })
      if (!path) return
      await saveSettings({ ...settings, sites: [...settings.sites, { origin, root: path }] })
      mode = 'on'
      await open(range)
    } catch (error) {
      fail(error)
    }
  }
}

// Highlights paint over the text, so the layout never shifts.
const highlight = new Highlight()
CSS.highlights.set('dowser', highlight)

let pointer = { x: 0, y: 0 }

function updateHighlight(/** @type {boolean} */ optionHeld) {
  highlight.clear()
  const range = mode === 'on' && optionHeld ? rangeAt(pointer.x, pointer.y) : null
  if (range) highlight.add(range)
  document.documentElement.classList.toggle('dowser-pointing', highlight.size > 0)
}

/**
 * Sites set up in Dowser take Option-click. On other web pages the first Option-click offers
 * to set the site up, until it is turned down. Everywhere else the browser keeps Option-click.
 * @type {'on' | 'ask' | 'off'}
 */
let mode = 'off'
async function updateMode() {
  const settings = await loadSettings()
  if (siteFor(settings, location.href)) mode = 'on'
  else mode = location.protocol.startsWith('http') && !settings.ignored.includes(location.origin) ? 'ask' : 'off'
}
void updateMode()
browser.storage.local.onChanged.addListener(() => void updateMode())

window.addEventListener(
  'mousemove',
  (event) => {
    pointer = { x: event.clientX, y: event.clientY }
    if (event.altKey || highlight.size) updateHighlight(event.altKey)
  },
  { capture: true, passive: true },
)
window.addEventListener('keydown', (event) => event.key === 'Alt' && updateHighlight(true), true)
window.addEventListener('keyup', (event) => event.key === 'Alt' && updateHighlight(false), true)
window.addEventListener('blur', () => updateHighlight(false))

/** The text picked on mousedown, before the browser clears the selection, and used on click. */
/** @type {Range | null} */
let picked = null

window.addEventListener(
  'mousedown',
  (event) => {
    if (ui && !event.composedPath().includes(ui.root)) hideForms()
    // Only real clicks count, so the page cannot trigger lookups with synthetic events.
    picked = event.isTrusted && mode !== 'off' && event.altKey && event.button === 0 ? rangeAt(event.clientX, event.clientY) : null
    if (!picked) return
    event.preventDefault()
    event.stopImmediatePropagation()
  },
  true,
)
window.addEventListener(
  'click',
  (event) => {
    if (!picked || !event.isTrusted) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (mode === 'on') void open(picked)
    else offerSetUp(picked)
    picked = null
  },
  true,
)
window.addEventListener('keydown', (event) => event.key === 'Escape' && hideForms(), true)
