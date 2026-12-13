import { useEffect } from 'react'
import styles from './Page.module.scss'
import { IconButton } from '../../common/IconButton'

export type PageAction = {
  icon: string
  on_click: () => void
  disabled?: boolean
  title?: string
}

type Props = {
  title?: string
  left_actions?: PageAction[]
  right_actions?: PageAction[]
  footer_slot?: React.ReactNode
  children: React.ReactNode
}

export const Page: React.FC<Props> = (props) => {
  useEffect(() => {
    const handle_mouse_up = (event: MouseEvent) => {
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
  }, [props.left_actions])

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        {props.title && (
          <div className={styles.header__title}>{props.title}</div>
        )}
        <div className={styles.header__actions}>
          {props.left_actions?.map((action, index) => (
            <IconButton
              key={index}
              codicon_icon={action.icon}
              on_click={action.on_click}
              disabled={action.disabled}
              title={action.title}
            />
          ))}
        </div>
        <div className={styles.header__actions}>
          {props.right_actions?.map((action, index) => (
            <IconButton
              key={index}
              codicon_icon={action.icon}
              on_click={action.on_click}
              disabled={action.disabled}
              title={action.title}
            />
          ))}
        </div>
      </div>
      {props.children}
      {props.footer_slot && (
        <div className={styles.footer}>{props.footer_slot}</div>
      )}
    </div>
  )
}
