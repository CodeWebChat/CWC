import { useState } from 'react'
import { Target } from '@shared/types/target'
import { use_compacting } from '@shared/hooks'
import { PromptType } from '@shared/types/prompt-type'
import { IconAccentButton as UiIconAccentButton } from '@ui/components/editor/prompt-view/IconAccentButton'
import { KeycapWrapper as UiKeycapWrapper } from '@ui/components/editor/common/KeycapWrapper'
import { IconButton as UiIconButton } from '@ui/components/editor/common/IconButton'
import { Tooltip } from '@ui/components/editor/common/Tooltip'
import styles from './Header.module.scss'
import { prompt_type_labels } from '../../prompt-type-labels'
import { use_translation } from '@/views/prompt/frontend/i18n/use-translation'
import { StatusBar as UiStatusBar } from '@ui/components/editor/prompt-view/StatusBar'
import { Spacer as UiSpacer } from '@ui/components/editor/prompt-view/Spacer'
import { CodeReviewList as UiCodeReviewList } from '@ui/components/editor/prompt-view/CodeReviewList'
import { CodeReviewListItem } from '@shared/types/code-review-list-item'

type Props = {
  target: Target
  on_show_home: () => void
  prompt_type: PromptType
  on_prompt_type_change: (prompt_type: PromptType) => void
  is_alt_pressed: boolean
  is_landscape: boolean
  is_browser_connection_status_bar_closed: boolean
  is_content_scrollable: boolean
  is_web_warning_visible: boolean
  is_api_warning_visible: boolean
  is_cli_warning_visible: boolean
  code_review_list: CodeReviewListItem[]
  has_update: boolean
}

export const Header: React.FC<Props> = (props) => {
  const { t } = use_translation()
  const { container_ref, compact_step } = use_compacting({
    is_disabled: props.is_landscape
  })
  const [is_back_hovered, set_is_back_hovered] = useState(false)

  return (
    <div
      className={styles.header}
      ref={container_ref}
      data-is-content-scrollable={props.is_content_scrollable}
    >
      <div className={styles.header__left}>
        <div className={styles.header__back}>
          <div
            className={styles.header__back_wrapper}
            onMouseEnter={() => set_is_back_hovered(true)}
            onMouseMove={() => {
              if (!is_back_hovered) set_is_back_hovered(true)
            }}
            onMouseLeave={() => set_is_back_hovered(false)}
          >
            <UiIconButton
              codicon_icon="chevron-left"
              on_click={props.on_show_home}
              aria_label={t('header.home')}
            />
            {props.has_update && <div className={styles.header__update_dot} />}
            {is_back_hovered && (
              <Tooltip
                message={t('header.home')}
                position={props.is_landscape ? 'right' : 'bottom'}
                translate={{ x: props.is_landscape ? undefined : -3 }}
                align={props.is_landscape ? undefined : 'left'}
              />
            )}
          </div>
        </div>

        <div className={styles.header__types}>
          {props.is_landscape &&
            props.target === 'WEB' &&
            (!props.is_browser_connection_status_bar_closed ||
              props.is_web_warning_visible ||
              props.code_review_list.length > 0) &&
            !props.is_content_scrollable && (
              <>
                <div
                  style={{
                    visibility: 'hidden',
                    pointerEvents: 'none',
                    width: 0
                  }}
                >
                  {!props.is_browser_connection_status_bar_closed && (
                    <>
                      <UiStatusBar
                        icon="codicon-debug-disconnect"
                        label=""
                        actions={[
                          {
                            id: 'run',
                            icon: 'codicon-play',
                            label: '',
                            title: '',
                            on_click: () => {}
                          }
                        ]}
                      />
                      <UiSpacer height={6} />
                    </>
                  )}
                  {props.is_web_warning_visible && (
                    <>
                      <UiStatusBar
                        icon="codicon-warning"
                        label=""
                        actions={[
                          {
                            id: 'settings',
                            icon: 'codicon-gear',
                            label: '',
                            title: '',
                            on_click: () => {}
                          }
                        ]}
                      />
                      <UiSpacer height={6} />
                    </>
                  )}
                  {props.code_review_list.length > 0 && (
                    <UiCodeReviewList
                      code_review_list={props.code_review_list}
                      on_code_review_list_item_click={() => {}}
                      on_selected_history_item_change={() => {}}
                      on_code_review_list_item_remove={() => {}}
                      translations={{
                        drop: t('code-review.drop'),
                        no_description: t('code-review.no-description')
                      }}
                    />
                  )}
                </div>
              </>
            )}
          {props.is_landscape &&
            props.target === 'CLI' &&
            (props.is_cli_warning_visible ||
              props.code_review_list.length > 0) &&
            !props.is_content_scrollable && (
              <>
                <div
                  style={{
                    visibility: 'hidden',
                    pointerEvents: 'none',
                    width: 0
                  }}
                >
                  {props.is_cli_warning_visible && (
                    <>
                      <UiStatusBar
                        icon="codicon-warning"
                        label=""
                        actions={[
                          {
                            id: 'settings',
                            icon: 'codicon-gear',
                            label: '',
                            title: '',
                            on_click: () => {}
                          }
                        ]}
                      />
                      <UiSpacer height={6} />
                    </>
                  )}
                  {props.code_review_list.length > 0 && (
                    <UiCodeReviewList
                      code_review_list={props.code_review_list}
                      on_code_review_list_item_click={() => {}}
                      on_selected_history_item_change={() => {}}
                      on_code_review_list_item_remove={() => {}}
                      translations={{
                        drop: t('code-review.drop'),
                        no_description: t('code-review.no-description')
                      }}
                    />
                  )}
                </div>
              </>
            )}
          {props.is_landscape &&
            props.target === 'API' &&
            (props.is_api_warning_visible ||
              props.code_review_list.length > 0) &&
            !props.is_content_scrollable && (
              <>
                <div
                  style={{
                    visibility: 'hidden',
                    pointerEvents: 'none',
                    width: 0
                  }}
                >
                  {props.is_api_warning_visible && (
                    <>
                      <UiStatusBar
                        icon="codicon-warning"
                        label=""
                        actions={[
                          {
                            id: 'settings',
                            icon: 'codicon-gear',
                            label: '',
                            title: '',
                            on_click: () => {}
                          }
                        ]}
                      />
                      <UiSpacer height={6} />
                    </>
                  )}
                  {props.code_review_list.length > 0 && (
                    <UiCodeReviewList
                      code_review_list={props.code_review_list}
                      on_code_review_list_item_click={() => {}}
                      on_selected_history_item_change={() => {}}
                      on_code_review_list_item_remove={() => {}}
                      translations={{
                        drop: t('code-review.drop'),
                        no_description: t('code-review.no-description')
                      }}
                    />
                  )}
                </div>
              </>
            )}
          <div className={styles.header__types__inner}>
            <UiKeycapWrapper char={props.is_alt_pressed ? 'E' : undefined}>
              <UiIconAccentButton
                label={prompt_type_labels['edit']}
                icon="edit-sparkle"
                is_active={props.prompt_type === 'edit'}
                active_color="blue"
                is_compact={
                  !props.is_landscape &&
                  (props.prompt_type === 'edit'
                    ? compact_step >= 2
                    : compact_step >= 1)
                }
                on_click={() => props.on_prompt_type_change('edit')}
              />
            </UiKeycapWrapper>
            <UiKeycapWrapper char={props.is_alt_pressed ? 'A' : undefined}>
              <UiIconAccentButton
                label={prompt_type_labels['ask']}
                icon="chat-sparkle"
                is_active={props.prompt_type === 'ask'}
                active_color="purple"
                is_compact={
                  !props.is_landscape &&
                  (props.prompt_type === 'ask'
                    ? compact_step >= 2
                    : compact_step >= 1)
                }
                on_click={() => props.on_prompt_type_change('ask')}
              />
            </UiKeycapWrapper>
          </div>
          {props.is_landscape && (
            <div
              style={{
                visibility: 'hidden',
                pointerEvents: 'none',
                width: 0
              }}
            >
              <UiStatusBar
                icon="codicon-debug-disconnect"
                label=""
                actions={[
                  {
                    id: 'run',
                    icon: 'codicon-play',
                    label: '',
                    title: '',
                    on_click: () => {}
                  }
                ]}
              />
            </div>
          )}
        </div>

        {props.is_landscape && (
          <div
            style={{
              visibility: 'hidden',
              pointerEvents: 'none'
            }}
          >
            <UiIconButton codicon_icon="chevron-left" />
          </div>
        )}
      </div>

      {!props.is_landscape && <div className={styles.header__right} />}
    </div>
  )
}
