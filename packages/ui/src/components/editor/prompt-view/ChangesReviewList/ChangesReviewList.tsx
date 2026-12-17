import cn from '@shared/utils/classnames'
import dayjs from 'dayjs'
import relativeTime from 'dayjs/plugin/relativeTime'
import { ChangesReviewListItem } from '@shared/types/changes-review-list-item'
import { use_periodic_re_render } from '../../../../hooks/use-periodic-re-render'
import { use_dayjs_locale } from '../../../../hooks/use-dayjs-locale'
import { PERIODIC_RE_RENDER_INTERVAL_MS } from '../../../../constants/intervals'
import { simplify_prompt_symbols } from '@shared/utils/simplify-prompt-symbols'
import styles from './ChangesReviewList.module.scss'

dayjs.extend(relativeTime)

type Props = {
  changes_review_list: ChangesReviewListItem[]
  on_changes_review_list_item_click: (item: ChangesReviewListItem) => void
  on_changes_review_list_item_remove: (created_at: number) => void
  selected_history_item_created_at?: number
  on_selected_history_item_change: (created_at: number) => void
  translations: {
    drop: string
    no_description: string
  }
}

export const ChangesReviewList: React.FC<Props> = (props) => {
  use_periodic_re_render(PERIODIC_RE_RENDER_INTERVAL_MS)
  use_dayjs_locale()

  if (props.changes_review_list.length === 0) {
    return null
  }

  return (
    <div className={styles['changes-review-list']}>
      {props.changes_review_list.map((item) => {
        const description =
          item.changes_description !== undefined
            ? item.changes_description
            : item.instructions
              ? simplify_prompt_symbols({ prompt: item.instructions })
              : ''

        return (
          <div
            key={item.created_at}
            className={cn(styles['changes-review-list__item'], {
              [styles['changes-review-list__item--selected']]:
                props.changes_review_list.length > 1 &&
                props.selected_history_item_created_at === item.created_at
            })}
            title={item.changes_description ?? item.instructions}
          >
            <div
              role="button"
              tabIndex={0}
              className={styles['changes-review-list__item__content']}
              onClick={() => {
                props.on_changes_review_list_item_click(item)
                props.on_selected_history_item_change(item.created_at)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  props.on_changes_review_list_item_click(item)
                  props.on_selected_history_item_change(item.created_at)
                }
              }}
            >
              <div
                className={
                  styles['changes-review-list__item__content__description']
                }
              >
                {item.is_not_looked_at ? (
                  <span
                    className={`codicon codicon-circle-filled ${styles['changes-review-list__item__content__description__new-indicator']}`}
                  />
                ) : null}
                {description ? (
                  <span>{description}</span>
                ) : (
                  <span
                    className={
                      styles[
                        'changes-review-list__item__content__description__no-description'
                      ]
                    }
                  >
                    {props.translations.no_description}
                  </span>
                )}
              </div>
              <div
                className={styles['changes-review-list__item__content__right']}
              >
                {item.lines_added !== undefined &&
                  item.lines_removed !== undefined &&
                  (item.lines_added > 0 || item.lines_removed > 0) && (
                    <div
                      className={
                        styles[
                          'changes-review-list__item__content__right__stats'
                        ]
                      }
                    >
                      <span
                        className={
                          styles[
                            'changes-review-list__item__content__right__stats__added'
                          ]
                        }
                      >
                        +{item.lines_added}
                      </span>
                      <span
                        className={
                          styles[
                            'changes-review-list__item__content__right__stats__removed'
                          ]
                        }
                      >
                        -{item.lines_removed}
                      </span>
                    </div>
                  )}
                <span
                  className={
                    styles['changes-review-list__item__content__right__date']
                  }
                >
                  {dayjs(item.created_at).fromNow()}
                </span>
              </div>
            </div>
            <div className={styles['changes-review-list__item__remove']}>
              <button
                className={styles['changes-review-list__item__remove__button']}
                onClick={() => {
                  props.on_changes_review_list_item_remove(item.created_at)
                }}
                title={props.translations.drop}
              >
                <span className="codicon codicon-close-small" />
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
