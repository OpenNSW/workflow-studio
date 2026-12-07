// #21b F17 (unit): why a workspace didn't open, in one sentence, with the raw message as the detail.
import { describe, expect, it } from 'vitest'
import { StudioError } from '@/domain/storage'
import { openFailureText } from '@/workspace/openErrors'

describe('F17 (unit): openFailureText', () => {
  it('F17: not_found says "There\'s no folder at <path>. Check the path, or create a new workspace." with the raw message as detail', () => {
    const error = new StudioError('not_found', 'stat /nope: no such file or directory', '/nope')
    const { summary, detail } = openFailureText(error, '/nope')
    expect(summary).toMatch(/^There['’]s no folder at \/nope\. Check the path, or create a new workspace\.$/)
    expect(detail).toContain('stat /nope: no such file or directory')
  })
})
