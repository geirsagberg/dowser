import assert from 'node:assert/strict'
import { test } from 'node:test'
import { plan, type SourceFile } from './edit.ts'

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

const editedText = (result: ReturnType<typeof plan>) => {
  assert.ok(result.ok, result.ok ? '' : result.error)
  return result.edit?.text
}

test('replaces text that spans lines, keeping the surrounding markup', () => {
  const text = editedText(plan([razor], 'Kartleggingsverktøyet i grunnleggende norsk', 'Kartleggingsverktøyet i grunnleggjande norsk'))
  assert.match(text!, /Kartleggingsverktøyet i grunnleggjande\n {8}norsk/)
})

test('matches whole words, so a short label does not match a longer one', () => {
  const result = plan([razor], 'Elev', 'Elever')
  assert.ok(result.ok)
  assert.equal(result.location.line, 2)
  assert.match(result.edit!.text, />Elever</)
  assert.match(result.edit!.text, />Elevundersøkelsen</)
})

test('edits the literal part of text with an interpolated value', () => {
  const text = editedText(plan([razor], 'Hei Geir, velkommen tilbake & lykke til', 'Hei Geir, velkommen igjen & lykke til'))
  assert.match(text!, /velkommen igjen &amp; lykke til/)
})

test('edits text in a string literal', () => {
  const text = editedText(plan([tsx], 'Tilganger', 'Mine tilganger'))
  assert.match(text!, /label: "Mine tilganger"/)
})

test('uses surrounding words to pick between equal matches', () => {
  const other: SourceFile = { path: 'src/Other.tsx', text: '<p>Hjelp</p>' }
  const result = plan([tsx, other], 'Hjelp med Tilgang', 'Hjelp til Tilgang')
  assert.ok(result.ok)
  assert.equal(result.location.path, 'src/AppShell.tsx')
})

test('uses element hints when the text alone is ambiguous', () => {
  const a: SourceFile = { path: 'a.tsx', text: '<Button variant="secondary">Avbryt</Button>' }
  const b: SourceFile = { path: 'b.tsx', text: '<Link to="/">Avbryt</Link>' }
  const result = plan([a, b], 'Avbryt', 'Lukk', { markup: ['<button', 'variant="secondary"'], nearby: [] })
  assert.ok(result.ok)
  assert.equal(result.location.path, 'a.tsx')
})

test('uses nearby text on the page when the text alone is ambiguous', () => {
  const a: SourceFile = { path: 'a.tsx', text: '<p>Avbryt</p><p>Slett bruker</p>' }
  const b: SourceFile = { path: 'b.tsx', text: '<p>Avbryt</p><p>Lagre</p>' }
  const result = plan([a, b], 'Avbryt', 'Lukk', { markup: [], nearby: ['Lagre'] })
  assert.ok(result.ok)
  assert.equal(result.location.path, 'b.tsx')
})

test('lists candidates when it cannot choose', () => {
  const a: SourceFile = { path: 'a.tsx', text: '<p>Avbryt</p>' }
  const b: SourceFile = { path: 'b.tsx', text: '<p>Avbryt</p>' }
  const result = plan([a, b], 'Avbryt', 'Lukk')
  assert.ok(!result.ok)
  assert.deepEqual(
    result.candidates.map((c) => c.path),
    ['a.tsx', 'b.tsx'],
  )
})

test('asks the chooser when it cannot choose, and marks the result', () => {
  const a: SourceFile = { path: 'a.tsx', text: '<p>Avbryt</p>' }
  const b: SourceFile = { path: 'b.tsx', text: '<p>Avbryt</p>' }
  const result = plan([a, b], 'Avbryt', 'Lukk', undefined, (candidates) => candidates.findIndex((c) => c.path === 'b.tsx'))
  assert.ok(result.ok)
  assert.equal(result.location.path, 'b.tsx')
  assert.equal(result.chosenByModel, true)
})

test('ignores tests when choosing, but reports them', () => {
  const spec: SourceFile = { path: 'e2e/shell.spec.ts', text: `getByText("Hjelp med Tilgang")` }
  const result = plan([tsx, spec], 'Hjelp med Tilgang', 'Hjelp til Tilgang')
  assert.ok(result.ok)
  assert.deepEqual(
    result.alsoInTests.map((l) => l.path),
    ['e2e/shell.spec.ts'],
  )
})

test('refuses characters that would need escaping', () => {
  const result = plan([tsx], 'Tilganger', 'Tilganger "alle"')
  assert.ok(!result.ok)
  assert.equal(result.candidates.length, 1)
})

test('locates text without editing when old and new are equal', () => {
  const result = plan([tsx], 'Hjelp med Tilgang', 'Hjelp med Tilgang')
  assert.ok(result.ok)
  assert.equal(result.edit, undefined)
  assert.deepEqual({ line: result.location.line, column: result.location.column }, { line: 3, column: 42 })
})
