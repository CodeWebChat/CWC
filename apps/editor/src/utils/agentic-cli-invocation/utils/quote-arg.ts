import * as os from 'os'

export const quote_arg = (arg: string): string => {
  if (os.platform() === 'win32') {
    return `"${arg.replace(/"/g, '""')}"`
  } else {
    return `'${arg.replace(/'/g, "'\\''")}'`
  }
}
