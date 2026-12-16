import React from 'react'
import { StatusBar } from '@ui/components/editor/prompt-view/StatusBar'
import { Tooltip } from '@ui/components/editor/common/Tooltip'
import { display_token_count } from '@shared/utils/display-token-count'
import styles from './PromptAttachments.module.scss'

type Props = {
  token_count?: number
  files_count?: number
  theme: 'blue' | 'purple'
  is_context_missing?: boolean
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
  const has_files = (props.files_count ?? 0) > 0
  const label = (
    props.files_count === 1
      ? props.translations.attaching_file
      : props.translations.attaching_files
  ).replace('{count}', String(props.files_count || 0))

  return (
    <div className={styles.container}>
      <StatusBar
        placement="bottom"
        theme={props.theme}
        icon="codicon-attach"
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
      {props.is_context_missing && (
        <div className={styles['tooltip-wrapper']}>
          <Tooltip
            message={props.translations.context_is_empty}
            position="bottom"
            align="left"
            is_warning
            theme="warning"
            translate={{ x: -2, y: 1 }}
            offset={7}
          />
        </div>
      )}
    </div>
  )
}
