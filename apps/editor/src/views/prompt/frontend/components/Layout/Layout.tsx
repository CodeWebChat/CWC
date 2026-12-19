import cn from '@shared/utils/classnames'
import styles from './Layout.module.scss'
import { Footer } from './Footer'
import { NewCodeReviewButton } from '../NewCodeReviewButton'

type Props = {
  children: React.ReactNode
  on_history_click?: () => void
  is_home_active?: boolean
  has_git_repository: boolean
  on_review_click: () => void
  is_new_code_review_hidden?: boolean
  has_new_code_review_transition?: boolean
}

export const Layout: React.FC<Props> = (props) => {
  return (
    <div className={styles.container}>
      <div className={styles.content}>
        {props.children}
        <div
          className={cn(styles['new-code-review'], {
            [styles['new-code-review--hidden']]:
              props.is_new_code_review_hidden,
            [styles['new-code-review--transition']]:
              props.has_new_code_review_transition
          })}
        >
          <NewCodeReviewButton
            has_git_repository={props.has_git_repository}
            on_click={props.on_review_click}
          />
        </div>
      </div>
      <Footer
        on_history_click={props.on_history_click}
        is_home_active={props.is_home_active}
      />
    </div>
  )
}
