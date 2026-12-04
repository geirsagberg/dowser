import assert from 'node:assert/strict'
import { test } from 'node:test'
import { find, type SourceFile } from './find.ts'

const razor: SourceFile = {
  path: 'Pages/Login.cshtml',
  text: `<form method="post">
    <button class="btn" name="scheme" value="@Schemes.Elev">Elev</button>
    <button class="btn" name="scheme" value="@Schemes.Survey">Elevundersøkelsen</button>
    <button class="btn" name="scheme" value="@Schemes.Tool">
        Kartleggingsverktøyet i grunnleggende
        norsk
    </button>
    <p>Hei @Model.Name, velkommen tilbake &amp; lykke til</p>
</form>
`,
}

const tsx: SourceFile = {
  path: 'src/AppShell.tsx',
  text: `const links = [{ to: "/tilganger", label: "Tilganger" }]
export function Shell() {
  return <footer><RouterLink to="/hjelp">Hjelp med Tilgang</RouterLink></footer>
}
`,
}

const where = (result: ReturnType<typeof find>) => {
  assert.ok(result.ok, result.ok ? '' : result.error)
  return { path: result.location.path, line: result.location.line, column: result.location.column }
}

test('finds text that spans lines', () => {
  assert.equal(where(find([razor], 'Kartleggingsverktøyet i grunnleggende norsk')).line, 5)
})

test('matches whole words, so a short label does not match a longer one', () => {
  assert.equal(where(find([razor], 'Elev')).line, 2)
})

test('finds the literal part of text with an interpolated value', () => {
  const text = 'Hei Geir, velkommen tilbake & lykke til'
  const start = text.indexOf('velkommen')
  assert.equal(where(find([razor], text, start, text.length)).line, 8)
})

test('finds text in a string literal', () => {
  assert.deepEqual(where(find([tsx], 'Tilganger')), { path: 'src/AppShell.tsx', line: 1, column: 44 })
})

test('points at the marked part, not the start of the text', () => {
  const text = 'Hjelp med Tilgang'
  assert.deepEqual(where(find([tsx], text)), { path: 'src/AppShell.tsx', line: 3, column: 42 })
  assert.equal(where(find([tsx], text, text.indexOf('Tilgang'), text.length)).column, 52)
})

test('marking part of a word still finds it', () => {
  const text = 'Hjelp med Tilgang'
  assert.equal(where(find([tsx], text, text.indexOf('ilg'), text.indexOf('ilg') + 3)).column, 53)
})

test('uses surrounding words to pick between equal matches', () => {
  const other: SourceFile = { path: 'src/Other.tsx', text: '<p>Hjelp</p>' }
  assert.equal(where(find([tsx, other], 'Hjelp med Tilgang', 0, 5)).path, 'src/AppShell.tsx')
})

test('uses element hints when the text alone is ambiguous', () => {
  const a: SourceFile = { path: 'a.tsx', text: '<Button variant="secondary">Avbryt</Button>' }
  const b: SourceFile = { path: 'b.tsx', text: '<Link to="/">Avbryt</Link>' }
  const result = find([a, b], 'Avbryt', 0, 6, { markup: ['<button', 'variant="secondary"'], nearby: [] })
  assert.equal(where(result).path, 'a.tsx')
})

test('uses nearby text on the page when the text alone is ambiguous', () => {
  const a: SourceFile = { path: 'a.tsx', text: '<p>Avbryt</p><p>Slett bruker</p>' }
  const b: SourceFile = { path: 'b.tsx', text: '<p>Avbryt</p><p>Lagre</p>' }
  assert.equal(where(find([a, b], 'Avbryt', 0, 6, { markup: [], nearby: ['Lagre'] })).path, 'b.tsx')
})

test('lists candidates when it cannot choose', () => {
  const a: SourceFile = { path: 'a.tsx', text: '<p>Avbryt</p>' }
  const b: SourceFile = { path: 'b.tsx', text: '<p>Avbryt</p>' }
  const result = find([a, b], 'Avbryt')
  assert.ok(!result.ok)
  assert.deepEqual(
    result.candidates.map((c) => c.path),
    ['a.tsx', 'b.tsx'],
  )
})

test('asks the chooser when it cannot choose, and marks the result', () => {
  const a: SourceFile = { path: 'a.tsx', text: '<p>Avbryt</p>' }
  const b: SourceFile = { path: 'b.tsx', text: '<p>Avbryt</p>' }
  const result = find([a, b], 'Avbryt', 0, 6, undefined, (candidates) => candidates.findIndex((c) => c.path === 'b.tsx'))
  assert.ok(result.ok)
  assert.equal(result.location.path, 'b.tsx')
  assert.equal(result.chosenByModel, true)
})

test('never picks tests', () => {
  const spec: SourceFile = { path: 'e2e/shell.spec.ts', text: `getByText("Hjelp med Tilgang")` }
  assert.equal(where(find([spec, tsx], 'Hjelp med Tilgang')).path, 'src/AppShell.tsx')
})
