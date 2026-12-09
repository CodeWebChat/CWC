export const parse_flags = (flags_string?: string): string[] => {
  const custom_args: string[] = []
  if (!flags_string?.trim()) return custom_args

  let current_arg = ''
  let in_single_quote = false
  let in_double_quote = false

  for (let i = 0; i < flags_string.length; i++) {
    const char = flags_string[i]
    if (char === "'" && !in_double_quote) {
      in_single_quote = !in_single_quote
    } else if (char === '"' && !in_single_quote) {
      in_double_quote = !in_double_quote
    } else if (char === ' ' && !in_single_quote && !in_double_quote) {
      if (current_arg.length > 0) {
        custom_args.push(current_arg)
        current_arg = ''
      }
    } else {
      current_arg += char
    }
  }
  if (current_arg.length > 0) {
    custom_args.push(current_arg)
  }

  return custom_args
}
