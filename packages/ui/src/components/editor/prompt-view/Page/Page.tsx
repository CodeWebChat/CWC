import { useEffect, useState } from 'react'
import styles from './Page.module.scss'
import { IconButton } from '../../common/IconButton'
import { Tooltip } from '../../common/Tooltip'

type Props = {
  title?: string
  on_back_click?: () => void
  back_button_tooltip?: string
  header_slot?: React.ReactNode
  footer_slot?: React.ReactNode
  children: React.ReactNode
}

export const Page: React.FC<Props> = (props) => {
  const [is_back_hovered, set_is_back_hovered] = useState(false)

  useEffect(() => {
    const handle_mouse_up = (event: MouseEvent) => {
      if (event.button === 3 && props.on_back_click) {
        props.on_back_click()
      }
    }

    window.addEventListener('mouseup', handle_mouse_up)
    return () => {
      window.removeEventListener('mouseup', handle_mouse_up)
    }
  }, [])

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        {props.title && (
          <div className={styles.header__title}>{props.title}</div>
        )}
        <div>
          {props.on_back_click && (
            <div
              style={{ position: 'relative', display: 'flex' }}
              onMouseEnter={() => set_is_back_hovered(true)}
              onMouseLeave={() => set_is_back_hovered(false)}
            >
              {is_back_hovered && props.back_button_tooltip && (
                <Tooltip
                  message={props.back_button_tooltip}
                  position="right"
                  align="center"
                />
              )}
              <IconButton
                codicon_icon="chevron-left"
                on_click={props.on_back_click}
                title={
                  props.back_button_tooltip
                    ? undefined
                    : 'Return to previous screen'
                }
              />
            </div>
          )}
        </div>
        <div>{props.header_slot}</div>
      </div>
      {props.children}
      {props.footer_slot && (
        <div className={styles.footer}>{props.footer_slot}</div>
      )}
    </div>
  )
}
