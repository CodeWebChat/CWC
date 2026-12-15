export type ChangesDescriptionItem = {
  type: 'changes-description'
  description: string
}

export const parse_changes_description = (
  response: string
): ChangesDescriptionItem | null => {
  const trimmed = response.trim()
  if (trimmed.startsWith('**Changes description:**')) {
    const description = trimmed
      .substring('**Changes description:**'.length)
      .trim()
    return {
      type: 'changes-description',
      description
    }
  }
  return null
}
