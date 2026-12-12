import { useState } from 'react'
import cn from '@shared/utils/classnames'
import styles from './CompactableActionButton.module.scss'
import { Icon as UiIcon } from '../../common/Icon'
import { Tooltip } from '../../common/Tooltip'

export type CompactableActionButtonProps = {
  label: string
  title?: string
  codicon?: string
  icon?: React.ComponentProps<typeof UiIcon>['variant']
  is_compact?: boolean
  disabled?: boolean
  on_click?: () => void
  href?: string
  tooltip_align?: 'left' | 'right' | 'center'
}

export const CompactableActionButton: React.FC<CompactableActionButtonProps> = (
  props
) => {
  const [is_hovered, set_is_hovered] = useState(false)

  const content = (
    <>
      <div className={styles.button__icon}>
        {props.codicon && (
          <span className={cn('codicon', `codicon-${props.codicon}`)} />
        )}
        {props.icon && <UiIcon variant={props.icon} />}
      </div>
      <span className={styles.button__text}>{props.label}</span>
    </>
  )

  const className = cn(styles.button, {
    [styles['button--compact']]: props.is_compact
  })

  const button = props.href ? (
    <a
      className={className}
      href={props.href}
      title={props.is_compact ? undefined : props.title || props.label}
    >
      {content}
    </a>
  ) : (
    <button
      className={className}
      onClick={props.on_click}
      title={props.is_compact ? undefined : props.title}
      data-disabled={props.disabled ? 'true' : undefined}
    >
      {content}
    </button>
  )

  return (
    <div
      className={styles.container}
      onMouseEnter={() => set_is_hovered(true)}
      onMouseLeave={() => set_is_hovered(false)}
    >
      {props.is_compact && is_hovered && (
        <Tooltip
          message={props.title || props.label}
          position="top"
          align={props.tooltip_align}
          offset={
            props.tooltip_align && props.tooltip_align !== 'center'
              ? 5
              : undefined
          }
          translate={{ y: -6 }}
        />
      )}
      {button}
    </div>
  )
}
