import { useContext, useState } from 'react'
import cn from '@shared/utils/classnames'
import styles from './Layout.module.scss'
import { Footer } from './Footer'
import { LayoutContext } from '../../contexts/LayoutContext'
import { use_translation } from '../../i18n/use-translation'
import { Tooltip } from '@ui/components/editor/common/Tooltip'

type Props = {
  children: React.ReactNode
  on_history_click?: () => void
  is_home_active?: boolean
}

export const Layout: React.FC<Props> = (props) => {
  const { has_git_repository, on_review_click } = useContext(LayoutContext)
  const { t } = use_translation()
  const [is_hovered, set_is_hovered] = useState(false)
  const [is_focused, set_is_focused] = useState(false)

  return (
    <div className={styles.container}>
      <div className={styles.content}>
        {props.children}
        <div
          className={styles['floating-button']}
          onMouseEnter={() => set_is_hovered(true)}
          onMouseMove={() => {
            if (!is_hovered) set_is_hovered(true)
          }}
          onMouseLeave={() => set_is_hovered(false)}
        >
          <button
            onClick={on_review_click}
            disabled={!has_git_repository}
            aria-label={t('layout.new-code-review')}
            onFocus={(e) => {
              if (e.currentTarget.matches(':focus-visible')) {
                set_is_focused(true)
              }
            }}
            onBlur={() => set_is_focused(false)}
          >
            <span className={cn('codicon', 'codicon-add')} />
          </button>
          {(is_hovered || is_focused) && (
            <Tooltip
              message={
                has_git_repository
                  ? t('layout.new-code-review')
                  : t('layout.git-repository-required')
              }
              theme={!has_git_repository ? 'warning' : undefined}
              position="left"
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
