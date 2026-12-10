import * as fs from 'fs'

export const is_directory_path = (file_path: string): boolean => {
  try {
    return fs.lstatSync(file_path).isDirectory()
  } catch {
    return false
  }
}

export const is_existing_file = (file_path: string): boolean => {
  try {
    return fs.lstatSync(file_path).isFile()
  } catch {
    return false
  }
}
