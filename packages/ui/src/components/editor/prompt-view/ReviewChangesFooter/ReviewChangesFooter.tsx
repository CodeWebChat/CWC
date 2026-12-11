import { useEffect, useState } from 'react'
import { use_compacting } from '@shared/hooks'
import { Button } from '../../common/Button'
import styles from './ReviewChangesFooter.module.scss'

type Props = {
  on_stash: () => void
  on_drop: () => void
  on_keep: () => void
  is_stash_disabled?: boolean
  is_keep_disabled: boolean
  translations: {
    stash: string
    drop: string
    keep: string
  }
}

export const ReviewChangesFooter: React.FC<Props> = (props) => {
  const { container_ref, compact_step } = use_compacting()
  const [is_keep_focused, set_is_keep_focused] = useState(false)

  useEffect(() => {
    if (props.is_keep_disabled) {
      set_is_keep_focused(false)
      return
    }

    const timeout = setTimeout(() => {
      set_is_keep_focused(true)
    }, 500)
    return () => clearTimeout(timeout)
  }, [props.is_keep_disabled])

  return (
    <div className={styles.container} ref={container_ref}>
      <Button
        on_click={props.on_stash}
        disabled={props.is_stash_disabled}
        is_secondary
        title={props.translations.stash}
        codicon={compact_step >= 1 ? 'chevron-left' : undefined}
      >
        {compact_step < 1 && <span>{props.translations.stash}</span>}
      </Button>
      <Button
        on_click={props.on_drop}
        is_danger
        title={props.translations.drop}
        codicon={compact_step >= 2 ? 'close-small' : undefined}
      >
        {compact_step < 2 && <span>{props.translations.drop}</span>}
      </Button>
      <Button
        on_click={props.on_keep}
        disabled={props.is_keep_disabled}
        title={props.translations.keep}
        is_focused={is_keep_focused}
        codicon={compact_step >= 3 ? 'check' : undefined}
      >
        {compact_step < 3 && <span>{props.translations.keep}</span>}
      </Button>
    </div>
  )
}
