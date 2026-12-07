const UNITS: Readonly<Record<string, number>> = {
  ns: 1,
  us: 1e3,
  µs: 1e3,
  μs: 1e3,
  ms: 1e6,
  s: 1e9,
  m: 60e9,
  h: 3600e9,
}

/**
 * Go's `time.ParseDuration`: an optional sign, then one or more decimal numbers each followed by a unit
 * (`ns`, `us`, `µs`, `μs`, `ms`, `s`, `m`, `h`); `"0"` alone is zero. Returns nanoseconds, or null where Go refuses.
 */
export function parseGoDuration(s: string): number | null {
  const sign = s.startsWith('-') ? -1 : 1
  let rest = s.startsWith('-') || s.startsWith('+') ? s.slice(1) : s
  if (rest === '0') return 0
  if (rest === '') return null
  let total = 0
  while (rest !== '') {
    const number = /^(\d*)(?:\.(\d*))?/.exec(rest)
    const whole = number?.[1] ?? ''
    const fraction = number?.[2]
    // A number needs a digit before or after the point.
    if (number === null || number[0] === '' || (whole === '' && (fraction === undefined || fraction === ''))) {
      return null
    }
    rest = rest.slice(number[0].length)
    const unit = /^[^\d.]+/.exec(rest)?.[0]
    if (unit === undefined || !Object.hasOwn(UNITS, unit)) return null
    rest = rest.slice(unit.length)
    total +=
      Number(`${whole === '' ? '0' : whole}.${fraction === undefined || fraction === '' ? '0' : fraction}`) *
      UNITS[unit]
  }
  return total === 0 ? 0 : sign * total
}
