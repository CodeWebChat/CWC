import { useEffect, useState } from 'react'
import styles from './Page.module.scss'
import { IconButton } from '../../common/IconButton'
import { Tooltip } from '../../common/Tooltip'

export type PageAction = {
  icon: string
  on_click: () => void
  disabled?: boolean
  title?: string
  is_focused?: boolean
}

type Props = {
  title?: string
  left_actions?: PageAction[]
  right_actions?: PageAction[]
  children: React.ReactNode
}

const PageActionButton: React.FC<{
  action: PageAction
  align: 'left' | 'right'
}> = ({ action, align }) => {
  const [is_hovered, set_is_hovered] = useState(false)

  return (
    <div
      className={styles.header__action}
      onMouseEnter={() => set_is_hovered(true)}
      onMouseMove={() => {
        if (!is_hovered) set_is_hovered(true)
      }}
      onMouseLeave={() => set_is_hovered(false)}
    >
      <IconButton
        codicon_icon={action.icon}
        on_click={action.on_click}
        disabled={action.disabled}
        aria_label={action.title}
        is_focused={action.is_focused}
      />
      {action.title && is_hovered && (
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
            <PageActionButton key={index} action={action} align="left" />
          ))}
        </div>
        <div className={styles.header__actions}>
          {props.right_actions?.map((action, index) => (
            <PageActionButton key={index} action={action} align="right" />
          ))}
        </div>
      </div>
      {props.children}
    </div>
  )
}
