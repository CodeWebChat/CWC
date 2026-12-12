import cn from '@shared/utils/classnames'
import styles from './NavigationItemSection.module.scss'

type Props = {
  label: string
  is_active: boolean
}

export const NavigationItemSection: React.FC<Props> = (props) => {
  return (
    <div
      className={cn(styles.container, {
        [styles['container--active']]: props.is_active
      })}
    >
      <span className={styles.label}>{props.label}</span>
    </div>
  )
}
