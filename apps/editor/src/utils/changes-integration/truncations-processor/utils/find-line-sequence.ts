export const find_line_sequence = (params: {
  lines: string[]
  sequence: string[]
  start_idx: number
}): number => {
  if (params.sequence.length === 0) return -1
  if (params.start_idx >= params.lines.length) return -1

  for (
    let i = params.start_idx;
    i <= params.lines.length - params.sequence.length;
    i++
  ) {
    let match = true
    for (let j = 0; j < params.sequence.length; j++) {
      const orig_clean = params.lines[i + j].replace(/[\u200B\uFEFF]/g, '')
      const seq_clean = params.sequence[j].replace(/[\u200B\uFEFF]/g, '')
      if (orig_clean !== seq_clean) {
        match = false
        break
      }
    }
    if (match) return i
  }

  for (
    let i = params.start_idx;
    i <= params.lines.length - params.sequence.length;
    i++
  ) {
    let match = true
    for (let j = 0; j < params.sequence.length; j++) {
      const orig_clean = params.lines[i + j].replace(
        /[\u200B-\u200F\uFEFF]/g,
        ''
      )
      const seq_clean = params.sequence[j].replace(/[\u200B-\u200F\uFEFF]/g, '')
      if (orig_clean.trim() !== seq_clean.trim()) {
        match = false
        break
      }
    }
    if (match) return i
  }
  return -1
}
