// Option-click text to edit it and write the change to source.
// Option-Shift-click to open it in the editor without changing it.

const collapse = (/** @type {string} */ text) => text.replace(/\s+/g, ' ').trim()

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
    for (const rect of range.getClientRects()) {
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) return /** @type {Text} */ (node)
    }
  }
  return null
}

/**
 * Clues that help choose between equal matches: markup of the element and its parent,
 * and other text shown near it, which tends to live in the same file.
 */
function contextFor(/** @type {Text} */ node) {
  const markup = new Set()
  for (let el = node.parentElement, depth = 0; el && depth < 2; el = el.parentElement, depth++) {
    markup.add(`<${el.localName}`)
    for (const name of el.classList) markup.add(name)
    for (const { name, value } of el.attributes) if (name !== 'class' && name !== 'style' && value) markup.add(`${name}="${value}"`)
  }

  const own = collapse(node.data)
  const nearby = new Set()
  for (let el = node.parentElement, depth = 0; el && depth < 6 && nearby.size < 8; el = el.parentElement, depth++) {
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
  const root = document.createElement('retext-ui')
  const shadow = root.attachShadow({ mode: 'closed' })
  shadow.innerHTML = `
    <style>
      textarea, output {
        position: fixed; z-index: 2147483647; box-sizing: border-box;
        font: 14px/1.4 system-ui, sans-serif; color: #111; background: #fff;
        border: 2px solid #2563eb; border-radius: 6px; padding: 6px 8px;
        box-shadow: 0 4px 16px rgb(0 0 0 / 0.2);
      }
      textarea { resize: none; overflow: hidden; }
      output { right: 16px; bottom: 16px; max-width: 480px; white-space: pre-wrap; }
      output.error { border-color: #dc2626; }
      [hidden] { display: none; }
    </style>
    <textarea hidden rows="1"></textarea>
    <output hidden></output>
  `
  document.body.append(root)
  return {
    root,
    textarea: /** @type {HTMLTextAreaElement} */ (shadow.querySelector('textarea')),
    output: /** @type {HTMLOutputElement} */ (shadow.querySelector('output')),
  }
}

/** @type {ReturnType<typeof createUi> | null} */
let ui = null
/** @type {{ node: Text, original: string } | null} */
let editing = null
/** @type {number | undefined} */
let toastTimer

function toast(/** @type {string} */ message, /** @type {boolean} */ isError) {
  if (!ui) return
  const { output } = ui
  output.textContent = message
  output.className = isError ? 'error' : ''
  output.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => (output.hidden = true), isError ? 10000 : 4000)
}

function describe(/** @type {any} */ result) {
  const where = (/** @type {any} */ l) => `${l.path}:${l.line}`
  if (!result.ok) return [result.error, ...result.candidates.map(where)].join('\n')
  const lines = [`${result.saved ? 'Saved' : result.chosenByModel ? 'Probably' : 'Found'} in ${where(result.location)}`]
  if (result.chosenByModel) lines.push('Picked by the on-device model. Not saved, so check it in the editor.')
  const tests = result.alsoInTests
  if (tests.length) lines.push('Also in tests:', ...tests.slice(0, 3).map(where), ...(tests.length > 3 ? [`and ${tests.length - 3} more`] : []))
  return lines.join('\n')
}

/** Sends the change to the host. Returns whether it succeeded. */
async function send(/** @type {Text} */ node, /** @type {string} */ oldText, /** @type {string} */ newText) {
  try {
    const result = await browser.runtime.sendMessage({ type: 'edit', url: location.href, oldText, newText, context: contextFor(node) })
    toast(describe(result), !result.ok)
    return result.ok
  } catch (error) {
    toast(`Retext host failed: ${error instanceof Error ? error.message : error}`, true)
    return false
  }
}

function fitHeight(/** @type {HTMLTextAreaElement} */ textarea) {
  textarea.style.height = 'auto'
  textarea.style.height = `${textarea.scrollHeight + 4}px`
}

function startEditing(/** @type {Text} */ node) {
  const { textarea } = ui ?? (ui = setUpUi())
  editing = { node, original: node.data }
  const range = document.createRange()
  range.selectNodeContents(node)
  const rect = range.getBoundingClientRect()
  textarea.value = collapse(node.data)
  textarea.style.left = `${Math.max(8, rect.left - 10)}px`
  textarea.style.top = `${Math.max(8, rect.top - 8)}px`
  textarea.style.width = `${Math.min(window.innerWidth - 16, Math.max(rect.width + 20, 240))}px`
  textarea.hidden = false
  fitHeight(textarea)
  textarea.focus()
  textarea.select()
}

async function stopEditing(/** @type {boolean} */ save) {
  if (!editing || !ui) return
  const { node, original } = editing
  editing = null
  ui.textarea.hidden = true
  const oldText = collapse(original)
  const newText = collapse(ui.textarea.value)
  if (save && newText && newText !== oldText && (await send(node, oldText, newText))) return
  node.data = original
}

function setUpUi() {
  const created = createUi()
  const { textarea } = created

  // Live preview, keeping the source whitespace around the text.
  textarea.addEventListener('input', () => {
    fitHeight(textarea)
    if (!editing) return
    const [lead] = editing.original.match(/^\s*/) ?? ['']
    const [trail] = editing.original.match(/\s*$/) ?? ['']
    editing.node.data = lead + textarea.value + trail
  })
  textarea.addEventListener('keydown', (event) => {
    event.stopPropagation()
    if (event.key === 'Escape') void stopEditing(false)
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void stopEditing(true)
    }
  })
  textarea.addEventListener('blur', () => void stopEditing(false))
  return created
}

// Only sites set up in Retext take Option-click; everywhere else the browser keeps it.
let enabled = false
const updateEnabled = async () => (enabled = Boolean(siteFor(await loadSettings(), location.href)))
void updateEnabled()
browser.storage.local.onChanged.addListener(() => void updateEnabled())

window.addEventListener(
  'click',
  (event) => {
    if (!enabled || !event.altKey || (ui && event.composedPath().includes(ui.root))) return
    const node = textNodeAt(event.clientX, event.clientY)
    if (!node) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (event.shiftKey) {
      ui ??= setUpUi()
      void send(node, collapse(node.data), collapse(node.data))
    } else startEditing(node)
  },
  true,
)
