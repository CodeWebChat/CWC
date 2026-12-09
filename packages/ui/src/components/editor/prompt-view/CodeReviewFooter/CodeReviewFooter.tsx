import { useEffect, useState } from 'react'
import { use_compacting } from '@shared/hooks'
import { Button } from '../../common/Button'
import styles from './CodeReviewFooter.module.scss'

type Props = {
  on_back: () => void
  on_reject: () => void
  on_accept: () => void
  is_accept_disabled: boolean
  translations: {
    put_back: string
    reject: string
    accept: string
  }
}

export const CodeReviewFooter: React.FC<Props> = (props) => {
  const { container_ref, compact_step } = use_compacting()
  const [is_accept_focused, set_is_accept_focused] = useState(false)

  useEffect(() => {
    if (props.is_accept_disabled) {
      set_is_accept_focused(false)
      return
    }

    const timeout = setTimeout(() => {
      set_is_accept_focused(true)
    }, 500)
    return () => clearTimeout(timeout)
  }, [props.is_accept_disabled])

  return (
    <div className={styles.container} ref={container_ref}>
      <Button
        on_click={props.on_back}
        is_secondary
        title={props.translations.put_back}
        codicon={compact_step >= 1 ? 'chevron-left' : undefined}
      >
        {compact_step < 1 && <span>{props.translations.put_back}</span>}
      </Button>
      <Button
        on_click={props.on_reject}
        is_danger
        title={props.translations.reject}
        codicon={compact_step >= 2 ? 'close-small' : undefined}
      >
        {compact_step < 2 && <span>{props.translations.reject}</span>}
      </Button>
      <Button
        on_click={props.on_accept}
        disabled={props.is_accept_disabled}
        title={props.translations.accept}
        is_focused={is_accept_focused}
        codicon={compact_step >= 3 ? 'check' : undefined}
      >
        {compact_step < 3 && <span>{props.translations.accept}</span>}
      </Button>
    </div>
  )
}
