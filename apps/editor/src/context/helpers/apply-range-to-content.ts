export const apply_range_to_content = (params: {
  content: string
  range_string: string
}): string => {
  const lines = params.content.split(/\r?\n/)
  const total_lines = lines.length
  const included_lines = new Set<number>()

  const parts = params.range_string.trim().split(/\s+/)
  for (const part of parts) {
    const match = part.match(/^(\d+)?-(\d+)?$/)
    if (!match) continue

    const [, start_str, end_str] = match
    let start = start_str ? parseInt(start_str, 10) : 1
    let end = end_str ? parseInt(end_str, 10) : total_lines

    if (start < 1) start = 1
    if (end > total_lines) end = total_lines

    for (let i = start; i <= end; i++) {
      included_lines.add(i)
    }
  }

  if (included_lines.size === 0) {
    return ''
  }

  const sorted_indices = Array.from(included_lines).sort((a, b) => a - b)
  return sorted_indices.map((i) => lines[i - 1]).join('\n')
}
