export type SymbolClickHandlers = {
  on_go_to_file?: (file_path: string) => void
  on_pasted_lines_click?: (path: string, start?: string, end?: string) => void
  on_skill_click?: (agent: string, repo: string, skill_name: string) => void
  on_saved_context_click?: (context_type: string, context_name: string) => void
  on_open_image?: (hash: string) => void
  on_open_pasted_text?: (id: string) => void
  on_open_website?: (url: string) => void
  on_accuracy_boost_click?: () => void
  on_changes_click?: (branch_name: string) => void
  on_commit_click?: (
    repo_name: string,
    commit_hash: string,
    type: 'Commit' | 'CommitMessage' | 'CommitDiff',
    commit_message?: string
  ) => void
}

export const handle_symbol_click = (
  element: Element,
  handlers: SymbolClickHandlers
): boolean => {
  if (
    element.closest('[class*="symbol--non-interactive"]') ||
    element.closest('[data-type="snippet-symbol"]')
  ) {
    return false
  }

  const file_symbol_element = element.closest<HTMLElement>(
    '[data-type="file-symbol"]'
  )
  if (file_symbol_element) {
    const file_path = file_symbol_element.getAttribute('title')
    if (file_path) {
      handlers.on_go_to_file?.(file_path)
    }
  }

  const pasted_lines_symbol_element = element.closest<HTMLElement>(
    '[data-type="pasted-lines-symbol"]'
  )
  if (pasted_lines_symbol_element) {
    const path = pasted_lines_symbol_element.dataset.path
    const start_line = pasted_lines_symbol_element.dataset.startLine
    const start_col = pasted_lines_symbol_element.dataset.startCol
    const end_line = pasted_lines_symbol_element.dataset.endLine
    const end_col = pasted_lines_symbol_element.dataset.endCol
    if (path && start_line && start_col && end_line && end_col) {
      handlers.on_pasted_lines_click?.(
        path,
        `${start_line}:${start_col}`,
        `${end_line}:${end_col}`
      )
    }
  }

  const skill_symbol_element = element.closest<HTMLElement>(
    '[data-type="skill-symbol"]'
  )
  if (skill_symbol_element) {
    const agent = skill_symbol_element.dataset.agent
    const repo = skill_symbol_element.dataset.repo
    const skill_name = skill_symbol_element.dataset.skillName

    if (agent && repo && skill_name) {
      handlers.on_skill_click?.(agent, repo, skill_name)
    }
  }

  const saved_context_symbol_element = element.closest<HTMLElement>(
    '[data-type="saved-context-symbol"]'
  )
  if (saved_context_symbol_element) {
    const context_type = saved_context_symbol_element.dataset.contextType
    const context_name = saved_context_symbol_element.dataset.contextName

    if (context_type && context_name) {
      handlers.on_saved_context_click?.(context_type, context_name)
    }
  }

  const image_symbol_element = element.closest<HTMLElement>(
    '[data-type="image-symbol"]'
  )
  if (image_symbol_element) {
    const hash = image_symbol_element.dataset.hash
    if (hash) {
      handlers.on_open_image?.(hash)
    }
  }

  const pasted_text_symbol_element = element.closest<HTMLElement>(
    '[data-type="pasted-text-symbol"]'
  )
  if (pasted_text_symbol_element) {
    const hash = pasted_text_symbol_element.dataset.hash
    if (hash) {
      handlers.on_open_pasted_text?.(hash)
    }
  }

  const website_symbol_element = element.closest<HTMLElement>(
    '[data-type="website-symbol"]'
  )
  if (website_symbol_element) {
    const url = website_symbol_element.dataset.url
    if (url) {
      handlers.on_open_website?.(url)
    }
  }

  const accuracy_boost_symbol_element = element.closest<HTMLElement>(
    '[data-type="accuracy-boost-symbol"]'
  )
  if (accuracy_boost_symbol_element) {
    handlers.on_accuracy_boost_click?.()
  }

  const changes_symbol_element = element.closest<HTMLElement>(
    '[data-type="changes-symbol"]'
  )
  if (changes_symbol_element) {
    const branch_name = changes_symbol_element.dataset.branchName
    if (branch_name) {
      handlers.on_changes_click?.(branch_name)
    }
  }

  const commit_symbol_element =
    element.closest<HTMLElement>('[data-type="commit-symbol"]') ||
    element.closest<HTMLElement>('[data-type="commitmessage-symbol"]') ||
    element.closest<HTMLElement>('[data-type="commitdiff-symbol"]')
  if (commit_symbol_element) {
    const repo_name = commit_symbol_element.dataset.repoName
    const commit_hash = commit_symbol_element.dataset.commitHash
    const commit_message = commit_symbol_element.dataset.commitMessage
    const type =
      commit_symbol_element.dataset.type === 'commitmessage-symbol'
        ? 'CommitMessage'
        : commit_symbol_element.dataset.type === 'commitdiff-symbol'
          ? 'CommitDiff'
          : 'Commit'
    if (repo_name && commit_hash) {
      handlers.on_commit_click?.(repo_name, commit_hash, type, commit_message)
    }
  }

  return true
}
