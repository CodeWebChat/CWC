import { FC, useRef, useState, useMemo, useEffect } from 'react'
import {
  FileInReviewChanges,
  ItemInReviewChanges
} from '@shared/types/file-in-review-changes'
import {
  ApiConfigurationDetails,
  CliConfigurationDetails,
  WebConfigurationDetails
} from '@shared/types/stashed-changes-item'
import { simplify_prompt_symbols } from '@shared/utils/simplify-prompt-symbols'
import cn from '@shared/utils/classnames'
import styles from './ReviewChanges.module.scss'
import { TextItem, InlineFileItem, FileItem } from './components'
import { Scrollable } from '../../common/Scrollable'
import { Textarea } from '../../common/Textarea'
import { StatusBar } from '../StatusBar'

type Props = {
  items: ItemInReviewChanges[]
  has_multiple_workspaces: boolean
  on_focus_file: (file: { file_path: string; workspace_name?: string }) => void
  on_go_to_file: (file: { file_path: string; workspace_name?: string }) => void
  on_patch_repair: (file: {
    file_path: string
    workspace_name?: string
    force_model_selection?: boolean
  }) => void
  on_cancel_patch_repair: (file: {
    file_path: string
    workspace_name?: string
  }) => void
  on_toggle_file: (file: {
    file_path: string
    workspace_name?: string
    is_checked: boolean
  }) => void
  on_discard_user_changes: (file: {
    file_path: string
    workspace_name?: string
  }) => void
  on_preview_generated_code: (file: {
    file_path: string
    workspace_name?: string
    content: string
  }) => void
  on_fix_all_failed: (
    files: { file_path: string; workspace_name?: string }[],
    is_auto_run?: boolean
  ) => void
  instructions?: string
  on_instructions_change: (instructions?: string) => void
  api_configuration_details?: ApiConfigurationDetails
  cli_configuration_details?: CliConfigurationDetails
  web_configuration_details?: WebConfigurationDetails
  is_from_agentic_cli?: boolean
  is_from_uncommitted_changes?: boolean
  translations: {
    failed_to_apply_changes_to_file: string
    files_failed_to_apply_changes: string
    files_applied_with_fallback: string
    fix: string
    fix_all: string
    no_instructions: string
    type_something: string
    no_changes_to_review_yet: string
  }
}

export const ReviewChanges: FC<Props> = (props) => {
  const [last_clicked_file_index, set_last_clicked_file_index] = useState(
    () => {
      const first_non_deleted = props.items.findIndex(
        (i) => i.type === 'file' && i.file_state !== 'deleted'
      )
      return first_non_deleted !== -1
        ? first_non_deleted
        : props.items.findIndex((i) => i.type === 'file')
    }
  )
  const [expanded_text_items, set_expanded_text_items] = useState<Set<number>>(
    new Set()
  )
  const [is_fixing_all, set_is_fixing_all] = useState(false)
  const [has_attempted_auto_fix, set_has_attempted_auto_fix] = useState(false)
  const [is_editing_instructions, set_is_editing_instructions] = useState(false)
  const [edited_instructions, set_edited_instructions] = useState('')
  const scroll_top_ref = useRef(0)
  const scrollable_ref = useRef<any>(null)

  const toggle_expanded_text_item = (params: {
    index: number
    element: HTMLDivElement
  }) => {
    const scrollable_instance = scrollable_ref.current
    if (scrollable_instance) {
      const scroll_container = scrollable_instance.getScrollElement()
      if (scroll_container) {
        const scroll_container_rect = scroll_container.getBoundingClientRect()
        const element_rect = params.element.getBoundingClientRect()

        if (element_rect.top < scroll_container_rect.top) {
          // Element's top edge is above the scrollable viewport's top edge.
          // Restore scroll position to the distance of this top edge to the top.
          const element_position_in_scrollable_content =
            scroll_container.scrollTop +
            element_rect.top -
            scroll_container_rect.top -
            4
          scroll_top_ref.current = element_position_in_scrollable_content
        }
      }
    }

    set_expanded_text_items((prev) => {
      const new_set = new Set(prev)
      if (new_set.has(params.index)) {
        new_set.delete(params.index)
      } else {
        new_set.add(params.index)
      }
      return new_set
    })
  }

  const files_in_review_changes = useMemo(
    () => props.items.filter((i) => i.type === 'file') as FileInReviewChanges[],
    [props.items]
  )

  const applying_files = useMemo(
    () =>
      files_in_review_changes.filter(
        (f) => f.type === 'file' && f.is_applying
      ) as FileInReviewChanges[],
    [files_in_review_changes]
  )

  const prev_applying_count = useRef(0)
  useEffect(() => {
    if (prev_applying_count.current > 0 && applying_files.length === 0) {
      set_is_fixing_all(false)
    }
    prev_applying_count.current = applying_files.length
  }, [applying_files.length])

  const aggressive_fallback_count = useMemo(
    () =>
      files_in_review_changes.filter(
        (f) =>
          f.type === 'file' &&
          f.file_state !== 'deleted' &&
          f.diff_application_method === 'search_and_replace' &&
          !f.is_applied_with_patch_repair &&
          !f.is_applying
      ).length,
    [files_in_review_changes]
  )

  const error_count = useMemo(
    () =>
      files_in_review_changes.filter(
        (f) =>
          f.type === 'file' &&
          f.file_state !== 'deleted' &&
          f.is_apply_failed &&
          !f.is_applied_with_patch_repair &&
          !f.is_applying
      ).length,
    [files_in_review_changes]
  )

  useEffect(() => {
    if (
      error_count > 0 &&
      !is_fixing_all &&
      !has_attempted_auto_fix &&
      !props.is_from_agentic_cli &&
      !props.is_from_uncommitted_changes
    ) {
      set_is_fixing_all(true)
      set_has_attempted_auto_fix(true)
      const files_to_fix = files_in_review_changes
        .filter(
          (f) =>
            f.type === 'file' &&
            f.file_state !== 'deleted' &&
            f.is_apply_failed &&
            !f.is_applied_with_patch_repair
        )
        .map((f) => ({
          file_path: f.file_path,
          workspace_name: f.workspace_name
        }))
      props.on_fix_all_failed(files_to_fix, true)
    }
  }, [
    error_count,
    is_fixing_all,
    has_attempted_auto_fix,
    files_in_review_changes,
    props.is_from_agentic_cli,
    props.is_from_uncommitted_changes
  ])

  const get_status_text = (file: FileInReviewChanges) => {
    if (file.apply_status === 'waiting') return 'Waiting for server...'
    if (file.apply_status === 'thinking') return 'Thinking...'
    if (file.apply_status === 'receiving') return 'Receiving...'
    if (file.apply_status === 'done') return 'Done'
    return ''
  }

  const get_file_name = (path: string) => {
    const last_slash_index = path.lastIndexOf('/')
    return path.substring(last_slash_index + 1)
  }

  const get_dir_path = (path: string) => {
    const last_slash_index = path.lastIndexOf('/')
    return last_slash_index > -1 ? path.substring(0, last_slash_index) : ''
  }

  const get_instructions_font_size_class = (text: string): string => {
    const length = text.length
    if (length < 80) {
      return styles['instructions--large']
    } else if (length > 160) {
      return styles['instructions--small']
    }
    return ''
  }

  const simplified_instructions = useMemo(
    () =>
      props.instructions
        ? simplify_prompt_symbols({ prompt: props.instructions })
        : '',
    [props.instructions]
  )

  const handle_instructions_click = () => {
    set_edited_instructions(simplified_instructions)
    set_is_editing_instructions(true)
  }

  const handle_instructions_blur = () => {
    set_is_editing_instructions(false)
    const trimmed = edited_instructions.trim()
    const next_value = trimmed.length > 0 ? trimmed : undefined
    if (next_value !== (simplified_instructions.trim() || undefined)) {
      props.on_instructions_change(next_value)
    }
  }

  return (
    <Scrollable
      top_shadow
      ref={scrollable_ref}
      initial_scroll_top={scroll_top_ref.current}
      scroll_trigger={expanded_text_items.size}
      on_scroll={(top) => {
        scroll_top_ref.current = top
      }}
    >
      <div className={styles.container}>
        {(is_editing_instructions ||
          simplified_instructions ||
          props.items.length > 0) &&
          (is_editing_instructions ? (
            <div className={styles['instructions-editor']}>
              <Textarea
                value={edited_instructions}
                on_change={set_edited_instructions}
                on_blur={handle_instructions_blur}
                placeholder={props.translations.type_something}
                autofocus={true}
                blur_on_enter={true}
                min_rows={1}
                max_rows={6}
              />
            </div>
          ) : (
            <div
              className={cn(
                styles.instructions,
                get_instructions_font_size_class(simplified_instructions),
                {
                  [styles['instructions--empty']]: !simplified_instructions
                }
              )}
              title={props.instructions || props.translations.no_instructions}
              onClick={handle_instructions_click}
            >
              {simplified_instructions || props.translations.no_instructions}
            </div>
          ))}

        {applying_files.length > 0 && is_fixing_all && (
          <div className={styles['fix-all-progress']}>
            {applying_files.map((file) => (
              <div
                key={file.file_path}
                className={styles['fix-all-progress__item']}
              >
                <div className={styles['fix-all-progress__header']}>
                  <div className={styles['fix-all-progress__header__name']}>
                    <span>{get_file_name(file.file_path)}</span>
                    <span>
                      {props.has_multiple_workspaces && file.workspace_name
                        ? `${file.workspace_name}${get_dir_path(file.file_path) ? '/' : ''}`
                        : ''}
                      {get_dir_path(file.file_path)}
                    </span>
                  </div>
                  <span className={styles['fix-all-progress__header__status']}>
                    {get_status_text(file)}
                  </span>
                </div>
                <div className={styles['fix-all-progress__bar']}>
                  {file.apply_progress !== undefined ? (
                    <div
                      className={styles['fix-all-progress__bar__fill']}
                      style={{ width: `${file.apply_progress}%` }}
                    />
                  ) : (
                    <div
                      className={
                        styles['fix-all-progress__bar__fill--indeterminate']
                      }
                    />
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {error_count > 0 && (
          <StatusBar
            theme="error"
            icon="codicon-error"
            label={
              files_in_review_changes.length > 1
                ? props.translations.files_failed_to_apply_changes
                    .replace('{error_count}', String(error_count))
                    .replace(
                      '{total_count}',
                      String(files_in_review_changes.length)
                    )
                : props.translations.failed_to_apply_changes_to_file
            }
            actions={
              !props.is_from_agentic_cli && !props.is_from_uncommitted_changes
                ? [
                    {
                      id: 'fix',
                      icon: 'codicon-sparkle',
                      label:
                        error_count > 1
                          ? props.translations.fix_all
                          : props.translations.fix,
                      on_click: () => {
                        set_is_fixing_all(true)
                        const files_to_fix = files_in_review_changes
                          .filter(
                            (f) =>
                              f.type === 'file' &&
                              f.file_state !== 'deleted' &&
                              f.is_apply_failed &&
                              !f.is_applied_with_patch_repair &&
                              !f.is_applying
                          )
                          .map((f) => ({
                            file_path: f.file_path,
                            workspace_name: f.workspace_name
                          }))
                        props.on_fix_all_failed(files_to_fix, false)
                      }
                    }
                  ]
                : undefined
            }
          />
        )}

        {aggressive_fallback_count > 1 && (
          <div className={styles.status}>
            <StatusBar
              theme="warning"
              icon="codicon-warning"
              label={props.translations.files_applied_with_fallback
                .replace('{count}', String(aggressive_fallback_count))
                .replace(
                  '{total_count}',
                  String(files_in_review_changes.length)
                )}
            />
          </div>
        )}

        {props.items.length > 0 && (
          <div className={styles.list}>
            {props.items.map((item, index) => {
              if (item.type === 'file') {
                const file = item
                return (
                  <FileItem
                    key={index}
                    file={file}
                    is_selected={index === last_clicked_file_index}
                    has_multiple_workspaces={props.has_multiple_workspaces}
                    is_from_agentic_cli={props.is_from_agentic_cli}
                    is_from_uncommitted_changes={
                      props.is_from_uncommitted_changes
                    }
                    on_click={() => {
                      set_last_clicked_file_index(index)
                      props.on_focus_file({
                        file_path: file.file_path,
                        workspace_name: file.workspace_name
                      })
                    }}
                    on_toggle={(checked) =>
                      props.on_toggle_file({
                        file_path: file.file_path,
                        workspace_name: file.workspace_name,
                        is_checked: checked
                      })
                    }
                    on_discard_user_changes={() =>
                      props.on_discard_user_changes({
                        file_path: file.file_path,
                        workspace_name: file.workspace_name
                      })
                    }
                    on_preview_generated_code={() =>
                      props.on_preview_generated_code({
                        file_path: file.file_path,
                        workspace_name: file.workspace_name,
                        content: file.ai_content!
                      })
                    }
                    on_patch_repair={(force_model_selection) =>
                      props.on_patch_repair({
                        file_path: file.file_path,
                        workspace_name: file.workspace_name,
                        force_model_selection
                      })
                    }
                    on_cancel_patch_repair={() =>
                      props.on_cancel_patch_repair({
                        file_path: file.file_path,
                        workspace_name: file.workspace_name
                      })
                    }
                    on_go_to_file={() =>
                      props.on_go_to_file({
                        file_path: file.file_path,
                        workspace_name: file.workspace_name
                      })
                    }
                  />
                )
              } else if (item.type === 'inline-file') {
                return (
                  <InlineFileItem
                    key={index}
                    content={item.content}
                    language={item.language}
                    is_expanded={expanded_text_items.has(index)}
                    on_toggle={(element) =>
                      toggle_expanded_text_item({ index, element })
                    }
                  />
                )
              } else if (item.type === 'text') {
                return (
                  <TextItem
                    key={index}
                    content={item.content}
                    is_expanded={expanded_text_items.has(index)}
                    on_toggle={(element) =>
                      toggle_expanded_text_item({ index, element })
                    }
                  />
                )
              }
            })}
          </div>
        )}
        {files_in_review_changes.length === 0 && (
          <div className={styles.empty}>
            {props.translations.no_changes_to_review_yet}
          </div>
        )}
        {props.api_configuration_details && (
          <div className={styles.configuration}>
            {[
              props.api_configuration_details.provider,
              props.api_configuration_details.model,
              props.api_configuration_details.reasoning_effort
            ]
              .filter(Boolean)
              .map((item, i) => (
                <div key={i} title={item!}>
                  {item}
                </div>
              ))}
          </div>
        )}
        {props.cli_configuration_details && (
          <div className={styles.configuration}>
            {[
              props.cli_configuration_details.agent,
              props.cli_configuration_details.flags
            ]
              .filter(Boolean)
              .map((item, i) => (
                <div key={i} title={item!}>
                  {item}
                </div>
              ))}
          </div>
        )}
        {props.web_configuration_details && (
          <div className={styles.configuration}>
            {[
              props.web_configuration_details.chatbot,
              props.web_configuration_details.model,
              props.web_configuration_details.reasoning_effort
            ]
              .filter(Boolean)
              .map((item, i) => (
                <div key={i} title={item!}>
                  {item}
                </div>
              ))}
          </div>
        )}
      </div>
    </Scrollable>
  )
}
