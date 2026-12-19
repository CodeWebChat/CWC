import { useState } from 'react'
import cn from '@shared/utils/classnames'
import styles from './Layout.module.scss'
import { Footer } from './Footer'
import { IconButton } from '@ui/components/editor/common/IconButton'
import { Tooltip } from '@ui/components/editor/common/Tooltip'
import { use_translation } from '../../i18n/use-translation'
import { use_is_landscape } from '../../hooks/use-is-landscape'

type Props = {
  children: React.ReactNode
  on_history_click?: () => void
  is_home_active?: boolean
  has_git_repository: boolean
  on_review_click: () => void
  is_new_code_review_hidden?: boolean
  has_new_code_review_transition?: boolean
}

export const Layout: React.FC<Props> = (props) => {
  const { t } = use_translation()
  const is_landscape = use_is_landscape()
  const [is_new_code_review_hovered, set_is_new_code_review_hovered] =
    useState(false)
  const [is_new_code_review_focused, set_is_new_code_review_focused] =
    useState(false)

  return (
    <div className={styles.container}>
      <div className={styles.content}>
        {props.children}
        <div
          className={cn(styles['new-code-review'], {
            [styles['new-code-review--hidden']]:
              props.is_new_code_review_hidden,
            [styles['new-code-review--transition']]:
              props.has_new_code_review_transition
          })}
          onMouseEnter={() => set_is_new_code_review_hovered(true)}
          onMouseMove={() => {
            if (!is_new_code_review_hovered)
              set_is_new_code_review_hovered(true)
          }}
          onMouseLeave={() => set_is_new_code_review_hovered(false)}
          onFocus={(e) => {
            if ((e.target as HTMLElement).matches(':focus-visible')) {
              set_is_new_code_review_focused(true)
            }
          }}
          onBlur={() => set_is_new_code_review_focused(false)}
        >
          <IconButton
            codicon_icon="add"
            on_click={props.on_review_click}
            disabled={!props.has_git_repository}
            aria_label={t('layout.new-code-review')}
          />
          {(is_new_code_review_hovered || is_new_code_review_focused) && (
            <Tooltip
              message={
                props.has_git_repository
                  ? t('layout.new-code-review')
                  : t('layout.git-repository-required')
              }
              theme={!props.has_git_repository ? 'warning' : undefined}
              position={is_landscape ? 'right' : 'left'}
            />
          )}
        </div>
      </div>
      <Footer
        on_history_click={props.on_history_click}
        is_home_active={props.is_home_active}
      />
    </div>
  )
}
