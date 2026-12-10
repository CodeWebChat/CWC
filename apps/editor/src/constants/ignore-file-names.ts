import * as path from 'path'

export const IGNORE_FILE_NAMES = ['.gitignore', '.cursorignore'] as const

export const is_ignore_file = (file_path: string): boolean => {
  const basename = path.basename(file_path)
  return (IGNORE_FILE_NAMES as readonly string[]).includes(basename)
}
