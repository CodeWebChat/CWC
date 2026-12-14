import { normalize_path } from '@/utils/normalize-path'

export const prefix_gitignore_rules = (params: {
  gitignore_content: string
  relative_dir_path: string
}): string[] => {
  const normalized_dir = normalize_path(params.relative_dir_path)

  return params.gitignore_content
    .split(/\r?\n/)
    .map((rule) => rule.trim())
    .filter((rule) => rule && !rule.startsWith('#'))
    .map((rule) => {
      if (normalized_dir === '') {
        return rule
      }

      const is_negated = rule.startsWith('!')
      let actual_rule = is_negated ? rule.substring(1) : rule

      const is_anchored =
        actual_rule.indexOf('/') !== -1 &&
        actual_rule.indexOf('/') !== actual_rule.length - 1

      if (!is_anchored && !actual_rule.startsWith('**')) {
        actual_rule = `**/${actual_rule}`
      }

      if (actual_rule.startsWith('/')) {
        actual_rule = actual_rule.substring(1)
      }

      return `${is_negated ? '!' : ''}${normalized_dir}/${actual_rule}`
    })
}
