import styles from './TargetButton.module.scss'
import cn from '@shared/utils/classnames'
import { AsciiArtEffect } from '../AsciiArtEffect'
import { KeycapWrapper } from '../../common/KeycapWrapper'

type Props = {
  label: string
  description?: string
  on_click: () => void
  is_compact?: boolean
  disabled?: boolean
  hover_color?: 'blue' | 'purple'
  keycap_char?: string
  has_gripper?: boolean
}

export const TargetButton: React.FC<Props> = (props) => {
  return (
    <div
      className={cn(styles.wrapper, {
        [styles['wrapper--compact']]: props.is_compact
      })}
    >
      <button
        className={cn(styles.button, {
          [styles['button--compact']]: props.is_compact,
          [styles[`button--hover-${props.hover_color}`]]: props.hover_color
        })}
        onClick={props.disabled ? undefined : props.on_click}
        disabled={!!props.disabled}
      >
        <AsciiArtEffect />
        {props.has_gripper && (
          <div className={styles['button__grabber']}>
            <span className="codicon codicon-grabber" />
          </div>
        )}
        <KeycapWrapper
          char={props.keycap_char}
          className={styles['button__keycap-wrapper']}
        >
          <div className={styles['button__label']}>
            {props.label.split('').map((char, index) => (
              <span
                key={index}
                className={styles['button__label-char']}
                style={{ animationDelay: `${index * 0.05}s` }}
              >
                {char === ' ' ? '\u00A0' : char}
              </span>
            ))}
          </div>
        </KeycapWrapper>
        {props.description && !props.is_compact && (
          <div className={styles['button__description']}>
            <span>{props.description}</span>
            <span className="codicon codicon-chevron-right" />
          </div>
        )}
      </button>
    </div>
  )
}
