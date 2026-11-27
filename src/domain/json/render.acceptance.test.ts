// @vitest-environment node
// Acceptance tests for #12 (new list items copy their neighbour's layout all the way down), unit layer.
// Fixture: test/fixtures/acceptance/workspace-npqs (byte-identical copies from one-trade-artifacts@8ac83a47, see
// SOURCES.md there):
//   npqs/npqs_application_review/userinput_jsonform.json <- npqs/npqs_application_review/userinput_jsonform.json
//   npqs/npqs_visual_sample_draw/officer_review.json     <- npqs/npqs_visual_sample_draw/officer_review.json
// "The hand edit" is the file's own text changed by copy, paste and typing (src/test/acceptance/handEdits.ts), then
// Prettier 3.10.1 with the studio's .prettierrc, parser json and printWidth 120 (prettierJson).
//
// Neither file is Prettier-clean as checked in (Prettier writes their short broken arrays, e.g. `"required": [...]`,
// on one line), so each case runs on the file as checked in and on Prettier's output of it.
import { describe, expect, it } from 'vitest'
import { DEFAULT_FORMAT_OPTIONS, formatJson } from '@/domain/json/format'
import { parseJson, type JsonValue } from '@/domain/json/parse'
import { fixtureFiles, prettierJson } from '@/test/acceptance/fixtureFiles'
import { pasteItem, reorderItems, replaceOnce, textAt } from '@/test/acceptance/handEdits'

const FORM = 'npqs/npqs_application_review/userinput_jsonform.json'
const OFFICER_REVIEW = 'npqs/npqs_visual_sample_draw/officer_review.json'
/** Category "General Info": certificate_type, shipment_value, applicant_name, nppo_office_location, importing_country, transit_countries. */
const GENERAL_INFO = ['uiSchema', 'elements', 0, 'elements']
const APPLICANT_NAME = 2
const IMPORTING_COUNTRY = 4
const TRANSIT_COUNTRIES = 5

type Obj = { [k: string]: JsonValue }

/** The fixture file as checked in, and Prettier's output of it. */
async function sources(path: string): Promise<{ name: string; text: string }[]> {
  const text = fixtureFiles()[path]
  expect(text, path).toBeDefined()
  const clean = await prettierJson(text)
  expect(await prettierJson(clean)).toBe(clean)
  return [
    { name: 'as checked in', text },
    { name: 'Prettier-clean', text: clean },
  ]
}

function valueOf(text: string): JsonValue {
  const r = parseJson(text)
  if (!r.ok) throw new Error(r.error.message)
  return r.value
}

function generalInfo(value: JsonValue): Obj[] {
  return GENERAL_INFO.reduce<JsonValue>((v, k) => (v as Obj & JsonValue[])[k as never], value) as Obj[]
}

/**
 * True when `after` is `before` with one run of lines inserted whose trimmed text is `block`. Items of one array share
 * lines, so the run is looked for at every position.
 */
function isInsertionOf(before: string, after: string, block: string[]): boolean {
  const a = before.split('\n')
  const b = after.split('\n')
  if (b.length !== a.length + block.length) return false
  for (let i = 0; i + block.length <= b.length; i++) {
    const run = b.slice(i, i + block.length).map((l) => l.trim())
    if (run.every((l, j) => l === block[j]) && [...b.slice(0, i), ...b.slice(i + block.length)].join('\n') === before)
      return true
  }
  return false
}

const NEW_CONTROL: Obj = {
  type: 'Control',
  scope: '#/properties/destination_port/properties/label',
  options: { readOnly: true },
  label: 'Destination Port',
}

describe('AT-1: a new form Control keeps its neighbour\'s broken "options"', () => {
  it('AT-1: a Control inserted after importing_country equals the hand copy-paste, options broken over 3 lines', async () => {
    for (const { name, text } of await sources(FORM)) {
      const value = valueOf(text)
      expect(generalInfo(value)[IMPORTING_COUNTRY].scope).toBe('#/properties/importing_country/properties/label')
      generalInfo(value).splice(IMPORTING_COUNTRY + 1, 0, structuredClone(NEW_CONTROL))

      let copy = textAt(text, [...GENERAL_INFO, IMPORTING_COUNTRY])
      copy = replaceOnce(
        copy,
        '"#/properties/importing_country/properties/label"',
        '"#/properties/destination_port/properties/label"',
      )
      copy = replaceOnce(copy, '"Name of Importing Country"', '"Destination Port"')
      const handEdit = await prettierJson(pasteItem(text, GENERAL_INFO, IMPORTING_COUNTRY + 1, copy))

      const out = await formatJson(value, text, DEFAULT_FORMAT_OPTIONS)
      expect(out, name).toBe(handEdit)
      // Against the file saved without edits, the only change is the new Control, `{` line through `},` line. The item
      // spans 8 lines; tests.md says 7 (see qa.md).
      const unedited = await formatJson(valueOf(text), text, DEFAULT_FORMAT_OPTIONS)
      expect(
        isInsertionOf(unedited, out, [
          '{',
          '"type": "Control",',
          '"scope": "#/properties/destination_port/properties/label",',
          '"options": {',
          '"readOnly": true',
          '},',
          '"label": "Destination Port"',
          '},',
        ]),
        name,
      ).toBe(true)
    }
  })
})

describe('AT-3: an inline neighbour gives an inline inner object', () => {
  const NOTIFICATION: Obj = { id: 'notification', phase: 'POST_RESUME', properties: { channel: 'email' } }

  it("AT-3 (a): appended after payload_schema, the new extension's properties stay on one line", async () => {
    for (const { name, text } of await sources(OFFICER_REVIEW)) {
      const value = valueOf(text) as Obj
      ;(value.extensions as JsonValue[]).push(structuredClone(NOTIFICATION))

      let copy = textAt(text, ['extensions', 1])
      copy = replaceOnce(copy, '"payload_schema"', '"notification"')
      copy = replaceOnce(copy, '"PRE_RESUME"', '"POST_RESUME"')
      copy = replaceOnce(copy, '{ "form": "npqs-visual-sample-draw--officer-draw-form" }', '{ "channel": "email" }')
      const handEdit = await prettierJson(pasteItem(text, ['extensions'], 2, copy))

      const out = await formatJson(value, text, DEFAULT_FORMAT_OPTIONS)
      expect(out, name).toBe(handEdit)
      expect(out, name).toContain('\n      "properties": { "channel": "email" }\n')
    }
  })

  it("AT-3 (b): inserted first, before authz, the new extension's properties are broken over lines", async () => {
    for (const { name, text } of await sources(OFFICER_REVIEW)) {
      const value = valueOf(text) as Obj
      ;(value.extensions as JsonValue[]).unshift(structuredClone(NOTIFICATION))

      let copy = textAt(text, ['extensions', 0])
      copy = replaceOnce(copy, '"authz"', '"notification"')
      copy = replaceOnce(copy, '"PRE_RESUME"', '"POST_RESUME"')
      // Keep the copied `{` and its line break, and type the new member inside it.
      copy = replaceOnce(copy, textAt(text, ['extensions', 0, 'properties']), '{\n        "channel": "email"\n      }')
      const handEdit = await prettierJson(pasteItem(text, ['extensions'], 0, copy))

      const out = await formatJson(value, text, DEFAULT_FORMAT_OPTIONS)
      expect(out, name).toBe(handEdit)
      expect(out, name).toContain('\n      "properties": {\n        "channel": "email"\n      }\n')
    }
  })
})

describe("AT-4: shapes that don't line up follow Prettier's default", () => {
  it('AT-4: a Control inserted after applicant_name (no options) gets options on one line', async () => {
    for (const { name, text } of await sources(FORM)) {
      const value = valueOf(text)
      expect(generalInfo(value)[APPLICANT_NAME]).toEqual({ type: 'Control', scope: '#/properties/applicant_name' })
      generalInfo(value).splice(APPLICANT_NAME + 1, 0, structuredClone(NEW_CONTROL))

      // The item typed compactly; its own `{` breaks like its neighbour's, as #1's rule A3 writes it.
      const typed =
        '{\n"type": "Control", "scope": "#/properties/destination_port/properties/label", "options": {"readOnly": true}, "label": "Destination Port"}'
      const expected = await prettierJson(pasteItem(text, GENERAL_INFO, APPLICANT_NAME + 1, typed))

      const out = await formatJson(value, text, DEFAULT_FORMAT_OPTIONS)
      expect(out, name).toBe(expected)
      const unedited = await formatJson(valueOf(text), text, DEFAULT_FORMAT_OPTIONS)
      expect(
        isInsertionOf(unedited, out, [
          '{',
          '"type": "Control",',
          '"scope": "#/properties/destination_port/properties/label",',
          '"options": { "readOnly": true },',
          '"label": "Destination Port"',
          '},',
        ]),
        name,
      ).toBe(true)
    }
  })
})

describe('AT-5: arrays inside a new item line up by index', () => {
  it('AT-5: an appended deep copy of transit_countries is broken exactly where the original is', async () => {
    for (const { name, text } of await sources(FORM)) {
      const value = valueOf(text)
      const original = generalInfo(value)[TRANSIT_COUNTRIES]
      expect(original.scope).toBe('#/properties/transit_countries')
      const copyValue = structuredClone(original)
      copyValue.scope = '#/properties/via_countries'
      generalInfo(value).push(copyValue)

      const copy = replaceOnce(
        textAt(text, [...GENERAL_INFO, TRANSIT_COUNTRIES]),
        '"#/properties/transit_countries"',
        '"#/properties/via_countries"',
      )
      const handEdit = await prettierJson(pasteItem(text, GENERAL_INFO, TRANSIT_COUNTRIES + 1, copy))

      const out = await formatJson(value, text, DEFAULT_FORMAT_OPTIONS)
      expect(out, name).toBe(handEdit)
      // Every line of the copy is the original's, scope aside, at the same indentation.
      expect(out, name).toContain(`},\n          ${copy}\n        ]`)
    }
  })
})

describe("AT-6: a moved and edited item keeps its neighbours' layout", () => {
  it('AT-6: importing_country moved to the end with a new label equals the hand cut, paste and edit', async () => {
    for (const { name, text } of await sources(FORM)) {
      const value = valueOf(text)
      const items = generalInfo(value)
      const [moved] = items.splice(IMPORTING_COUNTRY, 1)
      moved.label = 'Importing Country'
      items.push(moved)

      const order = [0, 1, 2, 3, TRANSIT_COUNTRIES, IMPORTING_COUNTRY]
      const handEdit = await prettierJson(
        reorderItems(text, GENERAL_INFO, order, (i, t) =>
          i === IMPORTING_COUNTRY ? replaceOnce(t, '"Name of Importing Country"', '"Importing Country"') : t,
        ),
      )

      const out = await formatJson(value, text, DEFAULT_FORMAT_OPTIONS)
      expect(out, name).toBe(handEdit)
      expect(out, name).toMatch(
        /\n {12}"scope": "#\/properties\/importing_country\/properties\/label",\n {12}"options": \{\n {14}"readOnly": true\n {12}\},\n {12}"label": "Importing Country"\n {10}\}\n {8}\]/,
      )
    }
  })
})

describe("AT-N3: an item with no neighbour keeps Prettier's default", () => {
  it('AT-N3: added as the only item of an empty array, it is on one line', async () => {
    const out = await formatJson({ a: [{ b: { c: 1 } }] }, '{"a": []}', DEFAULT_FORMAT_OPTIONS)
    expect(out).toBe('{ "a": [{ "b": { "c": 1 } }] }\n')
  })

  it('AT-N3: deleted and added back as the only item in one change, it is on one line', async () => {
    const out = await formatJson({ a: [{ b: { c: 1 } }] }, '{"a": [{"b": {"c": 1}}]}', DEFAULT_FORMAT_OPTIONS)
    expect(out).toBe('{ "a": [{ "b": { "c": 1 } }] }\n')
  })
})
