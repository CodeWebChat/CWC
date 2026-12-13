import styles from './FieldGroup.module.scss'

type Props = {
  label?: string
  children?: React.ReactNode
}

export const FieldGroup: React.FC<Props> = (props) => {
  return (
    <div className={styles['field-group']}>
      {props.label && (
        <div className={styles['field-group__label']}>{props.label}</div>
      )}
      <div className={styles['field-group__content']}>{props.children}</div>
    </div>
  )
}
