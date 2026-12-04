// Finds where a piece of rendered text lives in source files and plans an edit to it.

export type SourceFile = { path: string; text: string }

/**
 * Clues from the page, used to choose between several matches:
 * markup of the element and its parents, and other text shown near it.
 */
export type Context = { markup: string[]; nearby: string[] }

export type Location = { path: string; line: number; column: number }

/** A place the text might come from, shown to a model that picks one. */
export type Candidate = Location & { snippet: string }

/** Picks one candidate by index, or returns undefined when none fits. */
export type Chooser = (candidates: Candidate[]) => number | undefined

/** The most candidates worth asking a model about, and the source they may show in total. */
const maxCandidates = 12
const snippetBudget = 4000

export type Plan =
  | { ok: true; location: Location; edit?: { path: string; text: string }; alsoInTests: Location[]; chosenByModel: boolean }
  | { ok: false; error: string; candidates: Location[] }

type Match = { file: SourceFile; start: number; end: number; bounds: number[] }

const entities: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
  '&#160;': ' ',
}

const isWordChar = (c: string | undefined) => c !== undefined && /[\p{L}\p{N}_]/u.test(c)
const isSpace = (c: string | undefined) => c !== undefined && /\s/.test(c)

/** Collapses whitespace the way the browser renders it. */
export const collapse = (text: string) => text.replace(/\s+/g, ' ').trim()

/**
 * Matches rendered text against source at `start`. Returns the source index of each gap
 * between rendered characters (length = text.length + 1), or null if it does not match.
 */
function matchAt(source: string, start: number, text: string): number[] | null {
  const bounds: number[] = []
  let j = start
  for (let i = 0; i < text.length; i++) {
    bounds.push(j)
    if (text[i] === ' ') {
      const before = j
      while (j < source.length) {
        if (isSpace(source[j])) j++
        else if (source.startsWith('&nbsp;', j) || source.startsWith('&#160;', j)) j += 6
        else break
      }
      if (j === before) return null
      continue
    }
    if (source[j] === text[i]) {
      j++
      continue
    }
    const entity = Object.keys(entities).find((e) => entities[e] === text[i] && source.startsWith(e, j))
    if (!entity) return null
    j += entity.length
  }
  bounds.push(j)
  return bounds
}

function findAll(files: SourceFile[], text: string): Match[] {
  const matches: Match[] = []
  for (const file of files) {
    const source = file.text
    for (let start = 0; start < source.length; start++) {
      if (source[start] !== text[0] && source[start] !== '&') continue
      if (isWordChar(source[start - 1]) && isWordChar(text[0])) continue
      const bounds = matchAt(source, start, text)
      if (!bounds) continue
      const end = bounds[bounds.length - 1]
      if (isWordChar(source[end]) && isWordChar(text[text.length - 1])) continue
      matches.push({ file, start, end, bounds })
    }
  }
  return matches
}

/** A few lines of source around a match, centred on it and at most `size` characters. */
function snippet(match: Match, size: number): string {
  const lines = match.file.text.split('\n')
  const line = locate(match).line - 1
  const text = lines.slice(Math.max(0, line - 4), line + 5).join('\n')
  const at = lines.slice(Math.max(0, line - 4), line).join('\n').length
  const start = Math.max(0, Math.min(at - size / 2, text.length - size))
  return text.slice(start, start + size)
}

function locate(match: Match, index = match.start): Location {
  const before = match.file.text.slice(0, index)
  const line = before.split('\n').length
  const column = index - before.lastIndexOf('\n')
  return { path: match.file.path, line, column }
}

/**
 * Scores a match by the element's markup just before it, and by nearby page text in its file.
 * Nearby text close to the match counts double.
 */
function score(match: Match, context: Context): number {
  const before = match.file.text.slice(Math.max(0, match.start - 400), match.start)
  const markup = context.markup.filter((hint) => before.includes(hint)).length
  const close = (m: Match) => Math.abs(m.start - match.start) < 2000
  const nearby = context.nearby
    .map((text) => findAll([match.file], text))
    .reduce((sum, found) => sum + (found.some(close) ? 2 : found.length > 0 ? 1 : 0), 0)
  return markup + nearby
}

/** Whether a match sits between tags or quotes, as text does, rather than inside code. */
function looksLikeText(match: Match): boolean {
  const before = match.file.text.slice(Math.max(0, match.start - 200), match.start).trimEnd().at(-1)
  const after = match.file.text.slice(match.end, match.end + 200).trimStart()[0]
  return before === '>' || after === '<' || (before !== undefined && before === after && `"'\``.includes(before))
}

/** Words around [a, b) in `text`, as start/end offsets that can grow one word at a time. */
function wordSteps(text: string, a: number, b: number) {
  const left: number[] = []
  const right: number[] = []
  for (let i = a - 1; i > 0; i--) if (text[i - 1] === ' ' && text[i] !== ' ') left.push(i)
  if (a > 0) left.push(0)
  for (let i = b + 1; i < text.length; i++) if (text[i] === ' ' && text[i - 1] !== ' ') right.push(i)
  if (b < text.length) right.push(text.length)
  return { left, right }
}

/**
 * Finds the smallest stretch of `text` around [a, b) that matches exactly one place,
 * growing word by word. Falls back to page context when the surrounding words run out.
 */
function findUnique(files: SourceFile[], text: string, a: number, b: number, context: Context) {
  const { left, right } = wordSteps(text, a, b)
  let start = a
  let end = b
  let l = 0
  let r = 0
  let matches = findAll(files, text.slice(start, end))
  while (matches.length > 1) {
    const options: [number, number, number, number][] = []
    if (l < left.length && r < right.length) options.push([left[l], right[r], l + 1, r + 1])
    if (l < left.length) options.push([left[l], end, l + 1, r])
    if (r < right.length) options.push([start, right[r], l, r + 1])
    const next = options
      .map(([s, e, nl, nr]) => ({ s, e, nl, nr, found: findAll(files, text.slice(s, e)) }))
      .find((option) => option.found.length > 0)
    if (!next) break
    ;({ s: start, e: end, nl: l, nr: r } = next)
    matches = next.found
  }
  if (matches.length > 1) {
    const textLike = matches.filter(looksLikeText)
    if (textLike.length > 0) matches = textLike
  }
  if (matches.length > 1) {
    const scored = matches.map((m) => ({ m, s: score(m, context) })).sort((x, y) => y.s - x.s)
    if (scored[0].s > scored[1].s) matches = [scored[0].m]
  }
  return { matches, start, end }
}

const isTest = (path: string) => /(^|\/)(tests?|__tests__|e2e)\/|Tests\/|\.(test|spec)\.[jt]sx?$|Tests?\.cs$/.test(path)

/** Characters we refuse to write, since they would need escaping in the source. */
function unsafeChars(path: string, source: string, start: number, end: number, text: string): string[] {
  const chars = new Set(['<', '>', '{', '}', '\\'])
  if (/\.(cshtml|razor)$/.test(path)) chars.add('@')
  for (const quote of ['"', "'", '`']) if (source[start - 1] === quote || source[end] === quote) chars.add(quote)
  return [...chars].filter((c) => text.includes(c))
}

/**
 * Plans an edit that changes `oldText` to `newText`. When they are equal, only locates the text.
 * Both are rendered text with whitespace collapsed.
 */
export function plan(
  files: SourceFile[],
  oldText: string,
  newText: string,
  context: Context = { markup: [], nearby: [] },
  choose?: Chooser,
): Plan {
  if (!oldText) return { ok: false, error: 'No text to look for.', candidates: [] }

  let p = 0
  while (p < oldText.length && p < newText.length && oldText[p] === newText[p]) p++
  let s = 0
  while (s < oldText.length - p && s < newText.length - p && oldText.at(-1 - s) === newText.at(-1 - s)) s++

  // The changed region, grown to whole words. With no change, the whole text.
  let a = oldText === newText ? 0 : p
  let b = oldText === newText ? oldText.length : oldText.length - s
  while (a > 0 && oldText[a - 1] !== ' ') a--
  while (b < oldText.length && oldText[b] !== ' ') b++
  if (a === b) {
    if (a > 0) a = wordSteps(oldText, a, b).left[0]
    else b = wordSteps(oldText, a, b).right[0]
  }
  const replacement = newText.slice(a, newText.length - (oldText.length - b))

  const sources = files.filter((f) => !isTest(f.path))
  const tests = files.filter((f) => isTest(f.path))
  const found = findUnique(sources, oldText, a, b, context)

  if (found.matches.length === 0) {
    return { ok: false, error: `Could not find “${oldText.slice(a, b)}” in the source.`, candidates: [] }
  }
  let chosenByModel = false
  if (found.matches.length > 1 && found.matches.length <= maxCandidates && choose) {
    const size = Math.floor(snippetBudget / found.matches.length)
    const index = choose(found.matches.map((m) => ({ ...locate(m), snippet: snippet(m, size) })))
    if (index !== undefined && found.matches[index]) {
      found.matches = [found.matches[index]]
      chosenByModel = true
    }
  }
  if (found.matches.length > 1) {
    return {
      ok: false,
      error: `“${oldText.slice(found.start, found.end)}” appears in ${found.matches.length} places.`,
      candidates: found.matches.map((m) => locate(m)),
    }
  }

  const match = found.matches[0]
  const from = match.bounds[a - found.start]
  const to = match.bounds[b - found.start]
  const location = locate(match, from)
  const alsoInTests = findAll(tests, oldText).filter(looksLikeText).map((m) => locate(m))

  if (oldText === newText) return { ok: true, location, alsoInTests, chosenByModel }

  const unsafe = unsafeChars(match.file.path, match.file.text, match.start, match.end, replacement)
  if (unsafe.length > 0) {
    return { ok: false, error: `Edit it in the editor: ${unsafe.join(' ')} needs escaping here.`, candidates: [location] }
  }

  const source = match.file.text
  return {
    ok: true,
    location,
    edit: { path: match.file.path, text: source.slice(0, from) + replacement + source.slice(to) },
    alsoInTests,
    chosenByModel,
  }
}
