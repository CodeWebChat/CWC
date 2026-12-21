import { useContext, useState } from 'react'
import styles from './Footer.module.scss'
import { use_compacting } from '@shared/hooks'
import { LayoutContext } from '../../../contexts/LayoutContext'
import { use_translation } from '../../../i18n/use-translation'
import cn from '@shared/utils/classnames'
import { CompactableActionButton } from '@ui/components/editor/prompt-view/CompactableActionButton'
import { Icon as UiIcon } from '@ui/components/editor/common/Icon'
import { Tooltip } from '@ui/components/editor/common/Tooltip'
import { use_dimmed_icons } from './hooks/use-dimmed-icons'

type Props = {
  on_history_click?: () => void
  is_home_active?: boolean
}

export const Footer: React.FC<Props> = (props) => {
  const {
    can_undo,
    has_changes_to_commit,
    on_undo_click,
    on_commit_click,
    on_run_agent_click
  } = useContext(LayoutContext)
  const { t } = use_translation()
  const { container_ref, compact_step } = use_compacting()

  const [is_discord_hovered, set_is_discord_hovered] = useState(false)
  const [is_donate_hovered, set_is_donate_hovered] = useState(false)

  const {
    is_alt,
    clear_leave_timeout,
    handle_left_mouse_enter,
    handle_footer_mouse_leave
  } = use_dimmed_icons(props.is_home_active)

  const is_alt_style = is_alt && !props.is_home_active

  const get_icon_button_class = (variant_class: string) =>
    cn(styles['footer__icon-button'], variant_class, {
      [styles['footer__icon-button--alt']]: is_alt_style
    })

  return (
    <div
      className={styles.footer}
      ref={container_ref}
      onMouseEnter={clear_leave_timeout}
      onMouseLeave={handle_footer_mouse_leave}
    >
      <div onMouseEnter={handle_left_mouse_enter}>
        <div
          className={styles['footer__icon-button-wrapper']}
          onMouseEnter={() => set_is_discord_hovered(true)}
          onMouseMove={() => {
            if (!is_discord_hovered) set_is_discord_hovered(true)
          }}
          onMouseLeave={() => set_is_discord_hovered(false)}
        >
          <a
            href="https://discord.gg/KJySXsrSX5"
            className={get_icon_button_class(
              styles['footer__icon-button--discord']
            )}
            aria-label={t('footer.community')}
            target="_blank"
            rel="noopener noreferrer"
          >
            <UiIcon variant="DISCORD" />
          </a>
          {is_discord_hovered && (
            <Tooltip
              message={t('footer.community')}
              position="top"
              align="left"
              translate={{ y: -5 }}
            />
          )}
        </div>
        <div
          className={styles['footer__icon-button-wrapper']}
          onMouseEnter={() => set_is_donate_hovered(true)}
          onMouseMove={() => {
            if (!is_donate_hovered) set_is_donate_hovered(true)
          }}
          onMouseLeave={() => set_is_donate_hovered(false)}
        >
          <a
            href="https://buymeacoffee.com/robertpiosik"
            className={get_icon_button_class(
              styles['footer__icon-button--donate']
            )}
            aria-label={t('footer.donate')}
            target="_blank"
            rel="noopener noreferrer"
          >
            <span className={cn('codicon', 'codicon-coffee')} />
          </a>
          {is_donate_hovered && (
            <Tooltip
              message={t('footer.donate')}
              position="top"
              align="center"
              translate={{ y: -5 }}
            />
          )}
        </div>
      </div>

      <div className={styles.footer__actions}>
        <CompactableActionButton
          is_compact={compact_step >= 2}
          on_click={props.on_history_click}
          codicon="history"
          label={t('footer.action.history')}
        />
        <CompactableActionButton
          is_compact={compact_step >= 1}
          on_click={on_undo_click}
          disabled={!can_undo}
          codicon="discard"
          label={t('footer.action.undo')}
        />
        <CompactableActionButton
          is_compact={compact_step >= 3}
          on_click={on_commit_click}
          disabled={!has_changes_to_commit}
          codicon="git-pull-request-comment"
          label={t('footer.action.commit')}
        />
        <CompactableActionButton
          is_compact={compact_step >= 4}
          on_click={on_run_agent_click}
          codicon="terminal"
          label={t('footer.action.run-agent')}
          tooltip_align="right"
        />
      </div>
    </div>
  )
}
