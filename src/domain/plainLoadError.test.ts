import { describe, expect, it } from 'vitest'
import { loadErrorFromParse } from '@/domain/artifacts/parse'
import { plainLoadError } from '@/domain/drilldown'

describe('plainLoadError with the parser code the loader keeps', () => {
  it('takes the phrase from `parser`, not from the message', () => {
    const error = loadErrorFromParse('a.json', {
      code: 'invalid_json',
      message: 'CloseBracketExpected',
      line: 2,
      column: 9,
    })
    expect(error.parser).toBe('CloseBracketExpected')
    expect(plainLoadError({ ...error, message: 'something else entirely' }).summary).toBe(
      'This file isn’t valid JSON: a closing bracket is missing (line 2, column 9).',
    )
  })

  it('names the repeated key of a duplicate_key from `parser`', () => {
    const error = loadErrorFromParse('a.json', {
      code: 'duplicate_key',
      message: 'duplicate key "id"',
      line: 3,
      column: 4,
    })
    expect(plainLoadError(error).summary).toBe('This file repeats a key: “id” (line 3, column 4).')
  })

  it('says only that the JSON is invalid when the parser reported something it has no phrase for', () => {
    const error = loadErrorFromParse('a.json', {
      code: 'invalid_json',
      message: 'file starts with a byte-order mark',
      line: 1,
      column: 1,
    })
    expect(plainLoadError(error).summary).toBe('This file isn’t valid JSON (line 1, column 1).')
  })
})
