import { useEffect, useRef, useState } from 'react'
import cn from '@shared/utils/classnames'
import styles from './Page.module.scss'
import { IconButton } from '../../common/IconButton'
import { Tooltip } from '../../common/Tooltip'

export type PageAction = {
  icon: string
  on_click: () => void
  disabled?: boolean
  title?: string
  is_focused?: boolean
  focus_key?: number
}

type Props = {
  title?: string
  left_actions?: PageAction[]
  right_actions?: PageAction[]
  is_disabled?: boolean
  children: React.ReactNode
}

const PageActionButton: React.FC<{
  action: PageAction
  align: 'left' | 'right'
  is_disabled?: boolean
}> = ({ action, align, is_disabled }) => {
  const [is_hovered, set_is_hovered] = useState(false)

  useEffect(() => {
    if (is_disabled) {
      set_is_hovered(false)
    }
  }, [is_disabled])

  return (
    <div
      className={styles.header__action}
      onMouseEnter={() => {
        if (!is_disabled) set_is_hovered(true)
      }}
      onMouseMove={() => {
        if (!is_disabled && !is_hovered) set_is_hovered(true)
      }}
      onMouseLeave={() => set_is_hovered(false)}
    >
      <IconButton
        codicon_icon={action.icon}
        on_click={() => {
          if (!is_disabled) action.on_click()
        }}
        disabled={action.disabled}
        aria_label={action.title}
        is_focused={!is_disabled && action.is_focused}
        focus_key={action.focus_key}
      />
      {action.title && is_hovered && !is_disabled && (
        <Tooltip
          message={action.title}
          position="bottom"
          align={align}
          translate={{ x: align == 'left' ? -3 : 3 }}
        />
      )}
    </div>
  )
}

export const Page: React.FC<Props> = (props) => {
  const container_ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (container_ref.current) {
      container_ref.current.inert = Boolean(props.is_disabled)
    }
  }, [props.is_disabled])

  useEffect(() => {
    const handle_mouse_up = (event: MouseEvent) => {
      if (props.is_disabled) return
      if (event.button === 3) {
        const back_action = props.left_actions?.find(
          (action) => action.icon === 'chevron-left'
        )
        if (back_action && !back_action.disabled) {
          back_action.on_click()
        }
      }
    }

    window.addEventListener('mouseup', handle_mouse_up)
    return () => {
      window.removeEventListener('mouseup', handle_mouse_up)
    }
  }, [props.left_actions, props.is_disabled])

  return (
    <div
      ref={container_ref}
      className={cn(styles.container, {
        [styles['container--disabled']]: props.is_disabled
      })}
    >
      <div className={styles.header}>
        {props.title && (
          <div className={styles.header__title}>{props.title}</div>
        )}
        <div className={styles.header__actions}>
          {props.left_actions?.map((action, index) => (
            <PageActionButton
              key={index}
              action={action}
              align="left"
              is_disabled={props.is_disabled}
            />
          ))}
        </div>
        <div className={styles.header__actions}>
          {props.right_actions?.map((action, index) => (
            <PageActionButton
              key={index}
              action={action}
              align="right"
              is_disabled={props.is_disabled}
            />
          ))}
        </div>
      </div>
      {props.children}
    </div>
  )
}
