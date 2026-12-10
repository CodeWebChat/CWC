import React from 'react'
import { StatusBar } from '@ui/components/editor/prompt-view/StatusBar'
import { display_token_count } from '@shared/utils/display-token-count'

type Props = {
  token_count?: number
  files_count?: number
  theme: 'blue' | 'purple' | 'warning'
  translations: {
    attaching_file: string
    attaching_files: string
    context_is_empty: string
    auto_context: string
    clear_context: string
    discover_codebase: string
  }
  is_alt_pressed?: boolean
  on_agentic_search: () => void
  on_clear_context: () => void
}

export const PromptAttachments: React.FC<Props> = (props) => {
  const is_warning = props.theme === 'warning'
  const has_files = (props.files_count ?? 0) > 0
  const label = is_warning
    ? props.translations.context_is_empty
    : (props.files_count === 1
        ? props.translations.attaching_file
        : props.translations.attaching_files
      ).replace('{count}', String(props.files_count || 0))

  return (
    <StatusBar
      placement="bottom"
      theme={props.theme}
      icon={is_warning ? 'codicon-warning' : 'codicon-attach'}
      label={label}
      description={
        (props.token_count ?? 0) > 0
          ? display_token_count(props.token_count ?? 0)
          : undefined
      }
      actions={[
        {
          id: 'auto-context',
          icon: 'codicon-sparkle',
          label: props.translations.auto_context,
          tooltip: props.translations.discover_codebase,
          tooltip_align: has_files ? undefined : 'right',
          keycap: props.is_alt_pressed ? 'F' : undefined,
          on_click: props.on_agentic_search
        },
        ...(has_files
          ? [
              {
                id: 'clear-context',
                icon: 'codicon-clear-all',
                tooltip: props.translations.clear_context,
                tooltip_align: 'right' as const,
                keycap: props.is_alt_pressed ? 'X' : undefined,
                on_click: props.on_clear_context
              }
            ]
          : [])
      ]}
    />
  )
}
