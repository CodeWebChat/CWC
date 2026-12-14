type SegmentMatcher = RegExp | 'GLOBSTAR'

type Rule = {
  regex: RegExp
  negative: boolean
  dir_only: boolean
  anchored: boolean
  segment_matchers?: SegmentMatcher[]
}

const IS_WINDOWS = process.platform === 'win32'
const ANY = '[\\s\\S]'

const escape_char = (char: string): string =>
  /[\\^$.*+?()[\]{}|]/.test(char) ? `\\${char}` : char

const escape_member = (char: string): string =>
  '\\]^-['.includes(char) ? `\\${char}` : char

const has_trailing_backslash = (text: string): boolean => {
  let count = 0
  while (text[text.length - 1 - count] === '\\') count++
  return count % 2 === 1
}

const trim_trailing_spaces = (line: string): string => {
  let end = line.length
  while (end > 0 && line[end - 1] === ' ') end--

  if (end < line.length) {
    let backslashes = 0
    while (line[end - 1 - backslashes] === '\\') backslashes++
    if (backslashes % 2 === 1) end++
  }

  return line.slice(0, end)
}

const parse_bracket = (params: {
  glob: string
  start: number
}): { source: string; end: number } | undefined => {
  let i = params.start + 1
  let negated = false

  if (params.glob[i] === '!' || params.glob[i] === '^') {
    negated = true
    i++
  }

  let members = ''
  let is_first = true

  while (i < params.glob.length) {
    let char = params.glob[i]

    if (char === ']' && !is_first) {
      const source = negated
        ? `[^/${members}]`
        : members
          ? `(?!/)[${members}]`
          : '(?!)'
      return { source, end: i }
    }
    is_first = false

    if (char === '\\') {
      i++
      if (i >= params.glob.length) return undefined
      char = params.glob[i]
    }

    if (
      params.glob[i + 1] === '-' &&
      i + 2 < params.glob.length &&
      params.glob[i + 2] !== ']'
    ) {
      let to = params.glob[i + 2]
      i += 3
      if (to === '\\') {
        to = params.glob[i]
        i++
        if (to === undefined) return undefined
      }
      if (char <= to) {
        members += `${escape_member(char)}-${escape_member(to)}`
      }
      continue
    }

    members += escape_member(char)
    i++
  }

  return undefined
}

const glob_to_source = (glob: string): string | undefined => {
  let source = ''
  let i = 0

  while (i < glob.length) {
    const char = glob[i]

    if (char === '\\') {
      source += escape_char(glob[i + 1])
      i += 2
    } else if (char === '*') {
      let end = i
      while (glob[end] === '*') end++

      const at_segment_start = i === 0 || glob[i - 1] === '/'
      const at_segment_end = end === glob.length || glob[end] === '/'

      if (end - i >= 2 && at_segment_start && at_segment_end) {
        if (end === glob.length) {
          source += `${ANY}+`
          i = end
        } else {
          source += `(?:${ANY}*/)?`
          i = end + 1
        }
      } else {
        source += '[^/]*'
        i = end
      }
    } else if (char === '?') {
      source += '[^/]'
      i++
    } else if (char === '[') {
      const bracket = parse_bracket({ glob, start: i })
      if (!bracket) return undefined
      source += bracket.source
      i = bracket.end + 1
    } else {
      source += escape_char(char)
      i++
    }
  }

  return source
}

const split_segments = (glob: string): string[] => {
  const segments: string[] = []
  let start = 0
  let i = 0

  while (i < glob.length) {
    const char = glob[i]
    if (char === '\\') {
      i += 2
    } else if (char === '[') {
      const bracket = parse_bracket({ glob, start: i })
      i = bracket ? bracket.end + 1 : i + 1
    } else if (char === '/') {
      segments.push(glob.slice(start, i))
      i++
      start = i
    } else {
      i++
    }
  }

  segments.push(glob.slice(start))
  return segments
}

const parse_rule = (params: {
  raw: string
  ignore_case: boolean
}): Rule | undefined => {
  let body = trim_trailing_spaces(params.raw)
  if (!body || body.startsWith('#')) return undefined

  const negative = body.startsWith('!')
  if (negative) body = body.slice(1)

  body = body.replace(/^\\([!#])/, '$1')

  const dir_only = body.endsWith('/')
  if (dir_only) body = body.slice(0, -1)

  if (!body || has_trailing_backslash(body)) return undefined

  const anchored = body.includes('/')
  if (body.startsWith('/')) body = body.slice(1)
  if (!body) return undefined

  const source = glob_to_source(body)
  if (source === undefined) return undefined

  const flags = params.ignore_case ? 'i' : ''
  const prefix = anchored ? '' : `(?:${ANY}*/)?`

  let segment_matchers: SegmentMatcher[] | undefined
  if (anchored) {
    segment_matchers = []
    for (const segment of split_segments(body)) {
      if (/^\*{2,}$/.test(segment)) {
        segment_matchers.push('GLOBSTAR')
      } else {
        const seg_source = glob_to_source(segment)
        if (seg_source === undefined) {
          segment_matchers = undefined
          break
        }
        segment_matchers.push(new RegExp(`^${seg_source}$`, flags))
      }
    }
  }

  return {
    regex: new RegExp(`^${prefix}${source}$`, flags),
    negative,
    dir_only,
    anchored,
    segment_matchers
  }
}

export class Ignore {
  private _rules: Rule[] = []
  private _cache = new Map<string, boolean>()
  private _matches_cache = new Map<string, boolean>()
  private _dir_cache = new Map<string, boolean>()
  private _ignore_case: boolean

  constructor(options?: { ignore_case?: boolean }) {
    this._ignore_case = options?.ignore_case ?? true
  }

  add(patterns: string | readonly string[]): this {
    const entries = typeof patterns === 'string' ? [patterns] : patterns

    for (const entry of entries) {
      for (const line of entry.split(/\r?\n/)) {
        const rule = parse_rule({
          raw: line,
          ignore_case: this._ignore_case
        })
        if (rule) this._rules.push(rule)
      }
    }

    this._cache.clear()
    this._matches_cache.clear()
    this._dir_cache.clear()
    return this
  }

  has_rules(): boolean {
    return this._rules.some((rule) => !rule.negative)
  }

  ignores(pathname: string): boolean {
    const { segments, is_dir } = this._parse_path(pathname)

    for (const prefix of this._build_prefixes({ segments, is_dir })) {
      if (this._test({ path: prefix.path, is_dir: prefix.is_dir })) return true
    }

    return false
  }

  matches(pathname: string): boolean {
    if (this._rules.length === 0) return false

    const { segments, is_dir } = this._parse_path(pathname)
    if (segments.length === 0) return false

    const key = is_dir ? `${segments.join('/')}/` : segments.join('/')
    const cached = this._matches_cache.get(key)
    if (cached !== undefined) return cached

    const prefixes = this._build_prefixes({ segments, is_dir })

    let result = false
    for (let i = this._rules.length - 1; i >= 0; i--) {
      const rule = this._rules[i]
      if (this._rule_matches_prefixes({ rule, prefixes })) {
        result = !rule.negative
        break
      }
    }

    this._matches_cache.set(key, result)
    return result
  }

  could_match_in_dir(params: {
    dir_path: string
    options?: { anchored_only?: boolean; anchored_until_index?: number }
  }): boolean {
    if (this._rules.length === 0) return false

    const { segments } = this._parse_path(params.dir_path)
    if (segments.length === 0) return false

    const anchored_only = params.options?.anchored_only ?? false
    const disallow_globstar_until =
      params.options?.anchored_until_index ?? (anchored_only ? Infinity : -1)
    const key = `${anchored_only ? 'a:' : ''}${disallow_globstar_until}:${segments.join('/')}`
    const cached = this._dir_cache.get(key)
    if (cached !== undefined) return cached

    const prefixes = this._build_prefixes({ segments, is_dir: true })

    let result = false
    for (let i = this._rules.length - 1; i >= 0; i--) {
      const rule = this._rules[i]
      if (rule.negative) {
        if (this._rule_matches_prefixes({ rule, prefixes })) {
          result = false
          break
        }
        continue
      }

      if (this._rule_matches_prefixes({ rule, prefixes })) {
        result = true
        break
      }

      if (!rule.anchored || !rule.segment_matchers) {
        if (anchored_only) continue
        result = true
        break
      }

      if (
        this._segments_match_prefix({
          matchers: rule.segment_matchers,
          dir_segments: segments,
          disallow_globstar_until
        })
      ) {
        result = true
        break
      }
    }

    this._dir_cache.set(key, result)
    return result
  }

  private _parse_path(pathname: string): {
    segments: string[]
    is_dir: boolean
  } {
    const normalized = IS_WINDOWS ? pathname.replace(/\\/g, '/') : pathname
    return {
      segments: normalized.split('/').filter(Boolean),
      is_dir: normalized.endsWith('/')
    }
  }

  private _build_prefixes(params: {
    segments: string[]
    is_dir: boolean
  }): { path: string; is_dir: boolean }[] {
    const prefixes: { path: string; is_dir: boolean }[] = []
    let current = ''
    for (let i = 0; i < params.segments.length; i++) {
      current = current
        ? `${current}/${params.segments[i]}`
        : params.segments[i]
      prefixes.push({
        path: current,
        is_dir: params.is_dir || i < params.segments.length - 1
      })
    }
    return prefixes
  }

  private _rule_matches_prefixes(params: {
    rule: Rule
    prefixes: { path: string; is_dir: boolean }[]
  }): boolean {
    for (const prefix of params.prefixes) {
      if (params.rule.dir_only && !prefix.is_dir) continue
      if (params.rule.regex.test(prefix.path)) {
        return true
      }
    }
    return false
  }

  private _segments_match_prefix(params: {
    matchers: SegmentMatcher[]
    dir_segments: string[]
    disallow_globstar_until?: number
  }): boolean {
    const disallow_globstar_until = params.disallow_globstar_until ?? -1
    for (let i = 0; i < params.dir_segments.length; i++) {
      if (i >= params.matchers.length) return false
      const matcher = params.matchers[i]
      if (matcher === 'GLOBSTAR') return i > disallow_globstar_until
      if (!matcher.test(params.dir_segments[i])) return false
    }
    return true
  }

  private _test(params: { path: string; is_dir: boolean }): boolean {
    const key = params.is_dir ? `${params.path}/` : params.path
    const cached = this._cache.get(key)
    if (cached !== undefined) return cached

    let result = false
    for (let i = this._rules.length - 1; i >= 0; i--) {
      const rule = this._rules[i]
      if (rule.dir_only && !params.is_dir) continue
      if (rule.regex.test(params.path)) {
        result = !rule.negative
        break
      }
    }

    this._cache.set(key, result)
    return result
  }
}
