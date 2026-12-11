import { useState } from 'react'
import { Target } from '@shared/types/target'
import { use_compacting } from '@shared/hooks'
import {
  ApiPromptType,
  WebPromptType,
  CliPromptType
} from '@shared/types/prompt-types'
import { IconAccentButton as UiIconAccentButton } from '@ui/components/editor/prompt-view/IconAccentButton'
import { KeycapWrapper as UiKeycapWrapper } from '@ui/components/editor/prompt-view/KeycapWrapper'
import { IconButton as UiIconButton } from '@ui/components/editor/common/IconButton'
import { Tooltip as UiTooltip } from '@ui/components/editor/common/Tooltip'
import styles from './Header.module.scss'
import {
  api_prompt_type_labels,
  web_prompt_type_labels,
  cli_prompt_type_labels
} from '../../prompt-type-labels'
import { use_translation } from '@/views/prompt/frontend/i18n/use-translation'
import { StatusBar as UiStatusBar } from '@ui/components/editor/prompt-view/StatusBar'
import { Spacer as UiSpacer } from '@ui/components/editor/prompt-view/Spacer'
import { StashedChanges as UiStashedChanges } from '@ui/components/editor/prompt-view/StashedChanges'
import { StashedChangesItem } from '@shared/types/stashed-changes-item'

type Props = {
  target: Target
  on_show_home: () => void
  web_prompt_type: WebPromptType
  api_prompt_type: ApiPromptType
  cli_prompt_type: CliPromptType
  on_web_prompt_type_change: (prompt_type: WebPromptType) => void
  on_api_prompt_type_change: (prompt_type: ApiPromptType) => void
  on_cli_prompt_type_change: (prompt_type: CliPromptType) => void
  is_alt_pressed: boolean
  is_landscape: boolean
  is_browser_connection_status_bar_closed: boolean
  is_content_scrollable: boolean
  is_web_warning_visible: boolean
  is_api_warning_visible: boolean
  is_cli_warning_visible: boolean
  stashed_changes: StashedChangesItem[]
  has_update: boolean
}

export const Header: React.FC<Props> = (props) => {
  const { t } = use_translation()
  const [is_back_hovered, set_is_back_hovered] = useState(false)
  const { container_ref, compact_step } = use_compacting({
    is_disabled: props.is_landscape
  })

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
            onMouseLeave={() => set_is_back_hovered(false)}
          >
            {is_back_hovered && (
              <UiTooltip
                message={t('header.back-to-home')}
                position="right"
                align="center"
              />
            )}
            <UiIconButton
              codicon_icon="chevron-left"
              on_click={props.on_show_home}
            />
            {props.has_update && <div className={styles.header__update_dot} />}
          </div>
        </div>

        <div className={styles.header__types}>
          {props.is_landscape &&
            props.target === 'WEB' &&
            (!props.is_browser_connection_status_bar_closed ||
              props.is_web_warning_visible ||
              props.stashed_changes.length > 0) &&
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
                  {props.stashed_changes.length > 0 && (
                    <UiStashedChanges
                      stashed_changes={props.stashed_changes}
                      on_stashed_changes_item_click={() => {}}
                      on_selected_history_item_change={() => {}}
                      on_stashed_changes_item_remove={() => {}}
                      translations={{
                        no_instructions: t('main.no-instructions'),
                        drop: t('review-changes.drop')
                      }}
                    />
                  )}
                </div>
              </>
            )}
          {props.is_landscape &&
            props.target === 'CLI' &&
            (props.is_cli_warning_visible ||
              props.stashed_changes.length > 0) &&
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
                  {props.stashed_changes.length > 0 && (
                    <UiStashedChanges
                      stashed_changes={props.stashed_changes}
                      on_stashed_changes_item_click={() => {}}
                      on_selected_history_item_change={() => {}}
                      on_stashed_changes_item_remove={() => {}}
                      translations={{
                        no_instructions: t('main.no-instructions'),
                        drop: t('review-changes.drop')
                      }}
                    />
                  )}
                </div>
              </>
            )}
          {props.is_landscape &&
            props.target === 'API' &&
            (props.is_api_warning_visible ||
              props.stashed_changes.length > 0) &&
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
                  {props.stashed_changes.length > 0 && (
                    <UiStashedChanges
                      stashed_changes={props.stashed_changes}
                      on_stashed_changes_item_click={() => {}}
                      on_selected_history_item_change={() => {}}
                      on_stashed_changes_item_remove={() => {}}
                      translations={{
                        no_instructions: t('main.no-instructions'),
                        drop: t('review-changes.drop')
                      }}
                    />
                  )}
                </div>
              </>
            )}
          {props.target === 'WEB' && (
            <>
              <div className={styles.header__types__inner}>
                <UiKeycapWrapper char={props.is_alt_pressed ? 'E' : undefined}>
                  <UiIconAccentButton
                    label={web_prompt_type_labels['edit']}
                    icon="edit-sparkle"
                    is_active={props.web_prompt_type === 'edit'}
                    active_color="blue"
                    is_compact={
                      !props.is_landscape &&
                      (props.web_prompt_type === 'edit'
                        ? compact_step >= 2
                        : compact_step >= 1)
                    }
                    on_click={() => props.on_web_prompt_type_change('edit')}
                  />
                </UiKeycapWrapper>
                <UiKeycapWrapper char={props.is_alt_pressed ? 'A' : undefined}>
                  <UiIconAccentButton
                    label={web_prompt_type_labels['ask']}
                    icon="chat-sparkle"
                    is_active={props.web_prompt_type === 'ask'}
                    active_color="purple"
                    is_compact={
                      !props.is_landscape &&
                      (props.web_prompt_type === 'ask'
                        ? compact_step >= 2
                        : compact_step >= 1)
                    }
                    on_click={() => props.on_web_prompt_type_change('ask')}
                  />
                </UiKeycapWrapper>
              </div>
            </>
          )}
          {props.target === 'API' && (
            <>
              <UiIconAccentButton
                label={api_prompt_type_labels['edit']}
                icon="edit-sparkle"
                is_active={props.api_prompt_type === 'edit'}
                active_color="blue"
                is_compact={!props.is_landscape && compact_step >= 1}
                on_click={() => props.on_api_prompt_type_change('edit')}
              />
            </>
          )}
          {props.target === 'CLI' && (
            <>
              <div className={styles.header__types__inner}>
                <UiKeycapWrapper char={props.is_alt_pressed ? 'E' : undefined}>
                  <UiIconAccentButton
                    label={cli_prompt_type_labels['edit']}
                    icon="edit-sparkle"
                    is_active={props.cli_prompt_type === 'edit'}
                    active_color="blue"
                    is_compact={
                      !props.is_landscape &&
                      (props.cli_prompt_type === 'edit'
                        ? compact_step >= 2
                        : compact_step >= 1)
                    }
                    on_click={() => props.on_cli_prompt_type_change('edit')}
                  />
                </UiKeycapWrapper>
                <UiKeycapWrapper char={props.is_alt_pressed ? 'A' : undefined}>
                  <UiIconAccentButton
                    label={cli_prompt_type_labels['ask']}
                    icon="chat-sparkle"
                    is_active={props.cli_prompt_type === 'ask'}
                    active_color="purple"
                    is_compact={
                      !props.is_landscape &&
                      (props.cli_prompt_type === 'ask'
                        ? compact_step >= 2
                        : compact_step >= 1)
                    }
                    on_click={() => props.on_cli_prompt_type_change('ask')}
                  />
                </UiKeycapWrapper>
              </div>
            </>
          )}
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
    </div>
  )
}
