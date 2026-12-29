import { useEffect, useRef } from 'react'
import styles from './IconButton.module.scss'
import cn from '@shared/utils/classnames'
import { Icon as UiIcon } from '../Icon'

type Props = {
  codicon_icon?: string
  icon?: React.ComponentProps<typeof UiIcon>['variant']
  on_click?: (e: any) => void
  on_mouse_down?: (e: any) => void
  href?: string
  title?: string
  aria_label?: string
  label?: string
  style?: React.CSSProperties
  disabled?: boolean
  is_focused?: boolean
  focus_key?: number
}

export const IconButton: React.FC<Props> = (props) => {
  const button_ref = useRef<HTMLButtonElement | HTMLAnchorElement>(null)

  useEffect(() => {
    if (props.is_focused && !props.disabled) {
      const interval = setInterval(() => {
        if (
          button_ref.current &&
          document.activeElement !== button_ref.current
        ) {
          button_ref.current.focus()
        } else {
          clearInterval(interval)
        }
      }, 10)
      return () => clearInterval(interval)
    }
  }, [props.is_focused, props.disabled, props.focus_key])

  const icon_element = (
    <span className={styles['icon-wrapper']}>
      {props.codicon_icon && (
        <span className={cn('codicon', `codicon-${props.codicon_icon}`)} />
      )}
      {props.icon && <UiIcon variant={props.icon} />}
    </span>
  )

  const label_element = props.label && <span>{props.label}</span>

  if (props.href) {
    return (
      <a
        ref={button_ref as React.RefObject<HTMLAnchorElement>}
        href={props.href}
        className={cn(styles['icon-button'], {
          [styles['with-label']]: !!props.label,
          [styles['icon-button--focused']]: props.is_focused
        })}
        onMouseDown={props.on_mouse_down}
        title={props.title}
        aria-label={props.aria_label}
        target="_blank"
        style={props.style}
        rel="noopener noreferrer"
      >
        {label_element}
        {icon_element}
      </a>
    )
  } else {
    return (
      <button
        ref={button_ref as React.RefObject<HTMLButtonElement>}
        className={cn(styles['icon-button'], {
          [styles['with-label']]: !!props.label,
          [styles['icon-button--focused']]: props.is_focused
        })}
        onMouseDown={props.on_mouse_down}
        onClick={props.on_click}
        title={props.title}
        aria-label={props.aria_label}
        disabled={props.disabled}
        style={props.style}
      >
        {label_element}
        {icon_element}
      </button>
    )
  }
}
