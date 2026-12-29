import { useContext, useState } from 'react'
import cn from '@shared/utils/classnames'
import styles from './Layout.module.scss'
import { Footer } from './Footer'
import { IconButton } from '@ui/components/editor/common/IconButton'
import { Tooltip } from '@ui/components/editor/common/Tooltip'
import { LayoutContext } from '../../contexts/LayoutContext'
import { use_translation } from '../../i18n/use-translation'
import { use_is_landscape } from '../../hooks/use-is-landscape'

type HeaderActionButtonProps = {
  codicon_icon: string
  on_click?: () => void
  disabled?: boolean
  aria_label: string
  tooltip_message: string
  tooltip_theme?: 'default' | 'warning'
  tooltip_position: 'top' | 'bottom' | 'left' | 'right'
  tooltip_align?: 'left' | 'right' | 'center'
  tooltip_translate?: { x?: number; y?: number }
  class_name?: string
}

const HeaderActionButton: React.FC<HeaderActionButtonProps> = (props) => {
  const [is_hovered, set_is_hovered] = useState(false)

  return (
    <div
      className={cn(styles['header-actions__item'], props.class_name)}
      onMouseEnter={() => set_is_hovered(true)}
      onMouseMove={() => {
        if (!is_hovered) set_is_hovered(true)
      }}
      onMouseLeave={() => set_is_hovered(false)}
    >
      <IconButton
        codicon_icon={props.codicon_icon}
        on_click={props.on_click}
        disabled={props.disabled}
        aria_label={props.aria_label}
      />
      {is_hovered && (
        <Tooltip
          message={props.tooltip_message}
          theme={props.tooltip_theme}
          position={props.tooltip_position}
          translate={props.tooltip_translate}
          align={props.tooltip_align}
        />
      )}
    </div>
  )
}

type Props = {
  children: React.ReactNode
  on_history_click?: () => void
  is_home_active?: boolean
  has_git_repository: boolean
  on_review_click: () => void
  is_header_actions_hidden?: boolean
  has_header_actions_transition?: boolean
}

export const Layout: React.FC<Props> = (props) => {
  const { can_undo, on_undo_click } = useContext(LayoutContext)
  const { t } = use_translation()
  const is_landscape = use_is_landscape()
  const is_target_selected_landscape = is_landscape && !props.is_home_active

  const default_tooltip_props = {
    tooltip_position: (is_landscape ? 'right' : 'bottom') as 'right' | 'bottom',
    tooltip_translate: is_landscape ? undefined : { x: 3 },
    tooltip_align: (is_landscape ? undefined : 'right') as 'right' | undefined
  }

  const bottom_left_tooltip_props = is_target_selected_landscape
    ? {
        tooltip_position: 'top' as const,
        tooltip_align: 'left' as const,
        tooltip_translate: { x: -3, y: -5 }
      }
    : default_tooltip_props

  const top_left_tooltip_props = is_target_selected_landscape
    ? {
        tooltip_position: 'bottom' as const,
        tooltip_align: 'left' as const,
        tooltip_translate: { x: -3 }
      }
    : default_tooltip_props

  return (
    <div className={styles.container}>
      <div className={styles.content}>
        {props.children}
        <div
          className={cn(styles['header-actions'], {
            [styles['header-actions--hidden']]: props.is_header_actions_hidden,
            [styles['header-actions--transition']]:
              props.has_header_actions_transition,
            [styles['header-actions--target-selected']]: !props.is_home_active
          })}
        >
          <HeaderActionButton
            codicon_icon="history"
            on_click={props.on_history_click}
            aria_label={t('layout.history')}
            tooltip_message={t('layout.history')}
            {...bottom_left_tooltip_props}
          />
          <HeaderActionButton
            codicon_icon="discard"
            on_click={on_undo_click}
            disabled={!can_undo}
            aria_label={t('layout.undo')}
            tooltip_message={t('layout.undo')}
            {...bottom_left_tooltip_props}
          />
          <HeaderActionButton
            class_name={styles['header-actions__item--new-code-review']}
            codicon_icon="add"
            on_click={props.on_review_click}
            disabled={!props.has_git_repository}
            aria_label={t('layout.new-code-review')}
            tooltip_message={
              props.has_git_repository
                ? t('layout.new-code-review')
                : t('layout.git-repository-required')
            }
            tooltip_theme={!props.has_git_repository ? 'warning' : undefined}
            {...top_left_tooltip_props}
          />
        </div>
      </div>
      <Footer is_home_active={props.is_home_active} />
    </div>
  )
}
