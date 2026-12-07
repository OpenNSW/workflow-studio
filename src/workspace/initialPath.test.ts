import { describe, expect, it } from 'vitest'
import { readWorkspaceParam } from '@/workspace/initialPath'

describe('readWorkspaceParam', () => {
  it('reads the decoded workspace parameter', () => {
    expect(readWorkspaceParam('?workspace=%2FUsers%2Fme%2Fone-trade-artifacts')).toBe('/Users/me/one-trade-artifacts')
    expect(readWorkspaceParam('?a=1&workspace=/x%20y')).toBe('/x y')
  })

  it('is undefined when it is missing or blank', () => {
    expect(readWorkspaceParam('')).toBeUndefined()
    expect(readWorkspaceParam('?other=1')).toBeUndefined()
    expect(readWorkspaceParam('?workspace=')).toBeUndefined()
    expect(readWorkspaceParam('?workspace=%20%20')).toBeUndefined()
  })
})
