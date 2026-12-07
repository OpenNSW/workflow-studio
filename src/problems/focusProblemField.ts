import type { Problem } from '@/domain/validation/problem'

/** The attribute an editor field carries to say which problem pointer it shows: `<path>#<pointer>`. */
export const PROBLEM_TARGET = 'data-problem-target'

/** `data-problem-target` for the field at `pointer` of the file at `path`. */
export function problemTarget(path: string, pointer: string): { 'data-problem-target': string } {
  return { 'data-problem-target': `${path}#${pointer}` }
}

const isPrefix = (field: string, pointer: string): boolean => field === pointer || pointer.startsWith(`${field}/`)

/** The members a template editor shows as one JSON field for what it has no field of its own. */
const CATCH_ALL = ['/plugin_properties/other', '/other']

/**
 * Moves focus to the field in `root` that shows `problem`: a field marked with the problem's path and the longest pointer
 * that is the problem's pointer or an ancestor of it (`data-problem-target`), else one marked only with a pointer
 * (`data-pointer`). A problem on a member no field shows goes to the editor's JSON field for other members. Returns
 * whether a field was found.
 */
export function focusProblemField(root: ParentNode, problem: Problem): boolean {
  const best = (candidates: { el: HTMLElement; pointer: string }[]): HTMLElement | null =>
    candidates
      .filter((c) => c.pointer !== '' && isPrefix(c.pointer, problem.pointer))
      .sort((a, b) => b.pointer.length - a.pointer.length)[0]?.el ?? null
  const targeted = [...root.querySelectorAll<HTMLElement>(`[${PROBLEM_TARGET}]`)].flatMap((el) => {
    const [path, ...rest] = (el.getAttribute(PROBLEM_TARGET) ?? '').split('#')
    return path === problem.path ? [{ el, pointer: rest.join('#') }] : []
  })
  const pointed = [...root.querySelectorAll<HTMLElement>('[data-pointer]')].map((el) => ({
    el,
    pointer: el.getAttribute('data-pointer') ?? '',
  }))
  let field = best(targeted) ?? best(pointed)
  if (field === null) {
    const catchAll = pointed.find((c) => CATCH_ALL.includes(c.pointer) && isUnder(c.pointer, problem.pointer))
    field = catchAll?.el ?? null
  }
  if (field === null) return false
  const input = field.matches('input, select, textarea, button')
    ? field
    : field.querySelector<HTMLElement>('input, select, textarea, button')
  ;(input ?? field).focus()
  return true
}

/** Whether a problem at `pointer` belongs to the catch-all field `field`: plugin properties to theirs, the rest to the file's. */
function isUnder(field: string, pointer: string): boolean {
  return field === '/other' ? !pointer.startsWith('/plugin_properties') : pointer.startsWith('/plugin_properties')
}
