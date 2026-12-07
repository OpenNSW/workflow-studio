// #21b F17 (unit): load errors in one plain sentence, with the raw text kept as the detail.
// Fixture: test/fixtures/acceptance/workspace-npqs (see SOURCES.md there), for one error the real parser produces.
import { describe, expect, it } from 'vitest'
import type { Artifact, LoadError } from '@/domain/artifacts/types'
import { loadErrorText, plainLoadError } from '@/domain/drilldown'
import { findArtifact } from '@/domain/workspace'
import { loadFixture } from '@/test/acceptance/canvasApp'

/** The detail is loadErrorText's text for the same error, unchanged. */
const rawText = (error: LoadError): string => loadErrorText({ loadError: error } as Artifact)

/**
 * Every code jsonc-parser's printParseErrorCode prints. A loaded file's error carries the code as `parser`, and its message
 * is `<path>: <code> (line L, column C)`.
 */
const PARSER_CODES = [
  'InvalidSymbol',
  'InvalidNumberFormat',
  'PropertyNameExpected',
  'ValueExpected',
  'ColonExpected',
  'CommaExpected',
  'CloseBraceExpected',
  'CloseBracketExpected',
  'EndOfFileExpected',
  'InvalidCommentToken',
  'UnexpectedEndOfComment',
  'UnexpectedEndOfString',
  'UnexpectedEndOfNumber',
  'InvalidUnicode',
  'InvalidEscapeCharacter',
  'InvalidCharacter',
]

const ISNT = "isn['’]t"

describe('F17 (unit): plainLoadError', () => {
  it('F17: CloseBracketExpected reads "This file isn\'t valid JSON: a closing bracket is missing (line 1, column 30)."', () => {
    const error: LoadError = {
      code: 'invalid_json',
      parser: 'CloseBracketExpected',
      message: 'npqs/a.json: CloseBracketExpected (line 1, column 30)',
      line: 1,
      column: 30,
    }
    const { summary, detail } = plainLoadError(error)
    expect(summary).toMatch(
      new RegExp(`^This file ${ISNT} valid JSON: a closing bracket is missing \\(line 1, column 30\\)\\.$`),
    )
    expect(detail).toBe(rawText(error))
  })

  it.each(PARSER_CODES)(
    'F17: parser code %s becomes a phrase, with its line and column; the code is only in the detail',
    (code) => {
      const error: LoadError = {
        code: 'invalid_json',
        parser: code,
        message: `npqs/a.json: ${code} (line 2, column 5)`,
        line: 2,
        column: 5,
      }
      const { summary, detail } = plainLoadError(error)
      expect(summary).toMatch(new RegExp(`^This file ${ISNT} valid JSON: \\S.* \\(line 2, column 5\\)\\.$`))
      expect(summary).not.toContain(code)
      expect(detail).toBe(rawText(error))
      expect(detail).toContain(code)
    },
  )

  it('F17: a parser code not in the table reads "This file isn\'t valid JSON (line L, column C)." with the code in the detail', () => {
    const error: LoadError = {
      code: 'invalid_json',
      parser: 'SomethingNewExpected',
      message: 'npqs/a.json: SomethingNewExpected (line 3, column 7)',
      line: 3,
      column: 7,
    }
    const { summary, detail } = plainLoadError(error)
    expect(summary).toMatch(new RegExp(`^This file ${ISNT} valid JSON \\(line 3, column 7\\)\\.$`))
    expect(detail).toContain('SomethingNewExpected')
  })

  it('F17: duplicate_key reads "This file repeats a key: …"', () => {
    const error: LoadError = {
      code: 'duplicate_key',
      parser: 'duplicate key "id"',
      message: 'npqs/a.json: duplicate key "id" (line 4, column 3)',
      line: 4,
      column: 3,
    }
    const { summary, detail } = plainLoadError(error)
    expect(summary).toMatch(/^This file repeats a key: /)
    expect(detail).toBe(rawText(error))
  })

  it.each([
    ['not_found', /^The file is missing\.$/],
    ['permission_denied', new RegExp(`^The studio ${ISNT} allowed to read this file\\.$`)],
    ['not_utf8', new RegExp(`^This file ${ISNT} UTF-8 text\\.$`)],
    ['io', new RegExp(`^This file couldn['’]t be read\\.$`)],
    ['too_large', new RegExp(`^This file couldn['’]t be read\\.$`)],
  ] as const)('F17: store code %s reads as a fixed sentence; the raw message is the detail', (code, expected) => {
    const error: LoadError = { code, message: `raw ${code} message` }
    const { summary, detail } = plainLoadError(error)
    expect(summary).toMatch(expected)
    expect(detail).toBe(`raw ${code} message`)
  })

  it.each(['invalid_artifact', 'invalid_row', 'duplicate_row', 'invalid_layout', 'format_config_invalid'] as const)(
    'F17: %s (the file was read) reads "This file isn\'t a valid <kind label>: <message>."',
    (code) => {
      const error: LoadError = { code, message: 'nodes must be a list' }
      const { summary, detail } = plainLoadError(error)
      expect(summary).toMatch(new RegExp(`^This file ${ISNT} a valid \\S.*: nodes must be a list\\.$`))
      expect(detail).toBe('nodes must be a list')
    },
  )

  it('F17: an error from the real parser (a truncated render.json) reads as a sentence, its raw text as the detail', async () => {
    const RENDER = 'npqs/npqs_visual_sample_draw/render.json'
    const { workspace } = await loadFixture('workspace-npqs', (files) => {
      files[RENDER] = files[RENDER].split('\n').slice(0, 6).join('\n')
    })
    const broken = findArtifact(workspace, {
      bundle: 'npqs',
      kind: 'generic_template',
      id: 'npqs-visual-sample-draw--review:render',
      version: '',
    })
    const error = broken!.loadError!
    expect(error.code).toBe('invalid_json')
    const { summary, detail } = plainLoadError(error)
    expect(summary).toMatch(new RegExp(`^This file ${ISNT} valid JSON: \\S.* \\(line \\d+, column \\d+\\)\\.$`))
    expect(summary).not.toContain(error.message)
    expect(detail).toBe(loadErrorText(broken!))
  })
})
