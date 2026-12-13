import cn from '@shared/utils/classnames'
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import { StashedChangesItem } from '@shared/types/stashed-changes-item'
import { use_periodic_re_render } from '../../../../hooks/use-periodic-re-render'
import { use_dayjs_locale } from '../../../../hooks/use-dayjs-locale'
import { simplify_prompt_symbols } from '@shared/utils/simplify-prompt-symbols'
import styles from './StashedChanges.module.scss'

dayjs.extend(relativeTime)

type Props = {
  stashed_changes: StashedChangesItem[]
  on_stashed_changes_item_click: (item: StashedChangesItem) => void
  on_stashed_changes_item_remove: (created_at: number) => void
  selected_history_item_created_at?: number
  on_selected_history_item_change: (created_at: number) => void
  translations: {
    no_instructions: string
    drop: string
  }
}

export const StashedChanges: React.FC<Props> = (props) => {
  // Re-render every minute to update the relative time of the stashed changes.
  use_periodic_re_render(60 * 1000)
  use_dayjs_locale()

  if (props.stashed_changes.length === 0) {
    return null
  }

  return (
    <div className={styles['stashed-changes']}>
      {props.stashed_changes.map((item) => (
        <div
          key={item.created_at}
          className={cn(styles['stashed-changes__item'], {
            [styles['stashed-changes__item--selected']]:
              props.stashed_changes.length > 1 &&
              props.selected_history_item_created_at === item.created_at
          })}
          title={item.overridden_instructions || item.instructions}
        >
          <div
            role="button"
            tabIndex={0}
            className={styles['stashed-changes__item__content']}
            onClick={() => {
              props.on_stashed_changes_item_click(item)
              props.on_selected_history_item_change(item.created_at)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                props.on_stashed_changes_item_click(item)
                props.on_selected_history_item_change(item.created_at)
              }
            }}
          >
            <div
              className={styles['stashed-changes__item__content__instructions']}
            >
              {item.is_not_looked_at ? (
                <span
                  className={`codicon codicon-circle-filled ${styles['stashed-changes__item__content__instructions__new-indicator']}`}
                />
              ) : null}
              {item.overridden_instructions || item.instructions ? (
                <span>
                  {item.overridden_instructions ||
                    simplify_prompt_symbols({ prompt: item.instructions! })}
                </span>
              ) : (
                <span
                  className={
                    styles[
                      'stashed-changes__item__content__instructions__no-instructions'
                    ]
                  }
                >
                  {props.translations.no_instructions}
                </span>
              )}
            </div>
            <div className={styles['stashed-changes__item__content__right']}>
              {item.lines_added !== undefined &&
                item.lines_removed !== undefined &&
                (item.lines_added > 0 || item.lines_removed > 0) && (
                  <div
                    className={
                      styles['stashed-changes__item__content__right__stats']
                    }
                  >
                    <span
                      className={
                        styles[
                          'stashed-changes__item__content__right__stats__added'
                        ]
                      }
                    >
                      +{item.lines_added}
                    </span>
                    <span
                      className={
                        styles[
                          'stashed-changes__item__content__right__stats__removed'
                        ]
                      }
                    >
                      -{item.lines_removed}
                    </span>
                  </div>
                )}
              <span
                className={
                  styles['stashed-changes__item__content__right__date']
                }
              >
                {dayjs(item.created_at).fromNow()}
              </span>
            </div>
          </div>
          <div className={styles['stashed-changes__item__remove']}>
            <button
              className={styles['stashed-changes__item__remove__button']}
              onClick={() => {
                props.on_stashed_changes_item_remove(item.created_at)
              }}
              title={props.translations.drop}
            >
              <span className="codicon codicon-close-small" />
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
