import React, { useState } from 'react'
import cn from '@shared/utils/classnames'
import styles from './StatusBar.module.scss'
import { KeycapWrapper } from '../../common/KeycapWrapper'
import { Tooltip } from '../../common/Tooltip'

export type StatusBarAction = {
  id: string
  icon: string
  label?: string
  title?: string
  tooltip?: string
  tooltip_align?: 'left' | 'center' | 'right'
  keycap?: string
  on_click: (e: React.MouseEvent) => void
}

export type Props = {
  label: string
  theme?: 'default' | 'warning' | 'success' | 'error' | 'blue' | 'purple'
  placement?: 'top' | 'bottom' | 'in-between'
  icon?: string
  icon_spin?: boolean
  description?: React.ReactNode
  actions?: StatusBarAction[]
  className?: string
}

export const StatusBar: React.FC<Props> = (props) => {
  const theme = props.theme ?? 'default'
  const [hovered_action, set_hovered_action] = useState<{
    id: string
    width: number
  } | null>(null)

  return (
    <div
      className={cn(
        styles.container,
        styles[`theme-${theme}`],
        props.placement
          ? styles[`placement-${props.placement}`]
          : styles.rounded,
        props.className
      )}
    >
      <div className={styles.content}>
        {props.icon && (
          <span className={styles.icon}>
            <span
              className={cn('codicon', props.icon, {
                'codicon-modifier-spin': props.icon_spin
              })}
            />
          </span>
        )}
        <label className={styles.label}>{props.label}</label>
        {props.description && (
          <span className={styles.description}>{props.description}</span>
        )}
      </div>
      {props.actions && props.actions.length > 0 && (
        <div className={styles.actions}>
          {props.actions.map((action, index) => {
            const is_last = index === props.actions!.length - 1
            const has_label = !!action.label
            const tooltip_align = action.tooltip_align || 'center'
            const tooltip_translate_x =
              is_last && tooltip_align === 'right' ? 8 : undefined
            const tooltip_offset =
              has_label && hovered_action?.id === action.id
                ? Math.round(hovered_action.width / 2) -
                  8 +
                  (tooltip_translate_x ?? 0)
                : is_last
                  ? 15
                  : 6

            const content = (
              <div
                key={action.id}
                className={cn(styles.action, {
                  [styles.last]: is_last,
                  [styles['no-label']]: !has_label
                })}
                onClick={action.on_click}
                title={action.title}
                onMouseEnter={(e) =>
                  set_hovered_action({
                    id: action.id,
                    width: e.currentTarget.offsetWidth
                  })
                }
                onMouseLeave={() => set_hovered_action(null)}
              >
                {hovered_action?.id === action.id && action.tooltip && (
                  <Tooltip
                    message={action.tooltip}
                    position="top"
                    align={tooltip_align}
                    offset={tooltip_offset}
                    translate={{ y: -7, x: tooltip_translate_x }}
                  />
                )}
                <span className={cn('codicon', action.icon)} />
                {action.label && <span>{action.label}</span>}
              </div>
            )

            if (action.keycap) {
              return (
                <KeycapWrapper key={action.id} char={action.keycap}>
                  {content}
                </KeycapWrapper>
              )
            }

            return content
          })}
        </div>
      )}
    </div>
  )
}
