import { FC, useRef, useState, useMemo, useEffect } from 'react'
import {
  FileInCodeReview,
  ItemInCodeReview
} from '@shared/types/file-in-code-review'
import {
  ApiConfigurationDetails,
  CliConfigurationDetails,
  WebConfigurationDetails
} from '@shared/types/code-review-list-item'
import { CHATBOTS } from '@shared/constants/chatbots'
import { simplify_prompt_symbols } from '@shared/utils/simplify-prompt-symbols'
import cn from '@shared/utils/classnames'
import styles from './CodeReview.module.scss'
import { TextItem, InlineFileItem, FileItem } from './components'
import { Scrollable } from '../../common/Scrollable'
import { Textarea, TextareaActionButton } from '../../common/Textarea'
import { ChatbotIcon } from '../../common/ChatbotIcon'
import { StatusBar } from '../StatusBar'

type Props = {
  items: ItemInCodeReview[]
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
  code_review_description?: string
  created_at?: number
  on_edit_code_review_description: (value: string) => void
  on_generate_code_review_description: () => void
  on_run_agent?: () => void
  api_configuration_details?: ApiConfigurationDetails
  cli_configuration_details?: CliConfigurationDetails
  web_configuration_details?: WebConfigurationDetails
  is_from_agentic_cli?: boolean
  is_from_code_review_command?: boolean
  translations: {
    failed_to_apply_changes_to_file: string
    files_failed_to_apply_changes: string
    files_applied_with_fallback: string
    fix: string
    fix_all: string
    no_description: string
    restore_original: string
    generate: string
    empty_state_heading: string
    empty_state: string
  }
}

export const CodeReview: FC<Props> = (props) => {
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

  const files_in_code_review = useMemo(
    () => props.items.filter((i) => i.type === 'file') as FileInCodeReview[],
    [props.items]
  )

  const applying_files = useMemo(
    () =>
      files_in_code_review.filter(
        (f) => f.type === 'file' && f.is_applying
      ) as FileInCodeReview[],
    [files_in_code_review]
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
      files_in_code_review.filter(
        (f) =>
          f.type === 'file' &&
          f.file_state !== 'deleted' &&
          f.diff_application_method === 'search_and_replace' &&
          !f.is_applied_with_patch_repair &&
          !f.is_applying
      ).length,
    [files_in_code_review]
  )

  const error_count = useMemo(
    () =>
      files_in_code_review.filter(
        (f) =>
          f.type === 'file' &&
          f.file_state !== 'deleted' &&
          f.is_apply_failed &&
          !f.is_applied_with_patch_repair &&
          !f.is_applying
      ).length,
    [files_in_code_review]
  )

  useEffect(() => {
    if (
      error_count > 0 &&
      !is_fixing_all &&
      !has_attempted_auto_fix &&
      !props.is_from_agentic_cli &&
      !props.is_from_code_review_command
    ) {
      set_is_fixing_all(true)
      set_has_attempted_auto_fix(true)
      const files_to_fix = files_in_code_review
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
    files_in_code_review,
    props.is_from_agentic_cli,
    props.is_from_code_review_command
  ])

  const get_status_text = (file: FileInCodeReview) => {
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

  const get_description_font_size_class = (text: string): string => {
    const length = text.length
    if (length > 160) {
      return styles['description--small']
    } else if (length < 80) {
      return styles['description--large']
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

  const displayed_description =
    props.code_review_description ?? simplified_instructions

  const [description, set_description] = useState(displayed_description)

  useEffect(() => {
    set_description((current) =>
      current.trim() === displayed_description ? current : displayed_description
    )
  }, [props.created_at, simplified_instructions, displayed_description])

  const handle_description_change = (value: string) => {
    set_description(value)
    props.on_edit_code_review_description(value)
  }

  const { total_lines_added, total_lines_removed } = useMemo(() => {
    const checked_files = files_in_code_review.filter((f) => f.is_checked)
    return {
      total_lines_added: checked_files.reduce(
        (sum, f) => sum + f.lines_added,
        0
      ),
      total_lines_removed: checked_files.reduce(
        (sum, f) => sum + f.lines_removed,
        0
      )
    }
  }, [files_in_code_review])

  const configuration = useMemo<{
    title: string
    details: string[]
    chatbot?: keyof typeof CHATBOTS
  } | null>(() => {
    if (props.api_configuration_details) {
      return {
        title: props.api_configuration_details.model,
        details: [
          props.api_configuration_details.provider,
          props.api_configuration_details.reasoning_effort
        ].filter(Boolean) as string[]
      }
    }
    if (props.cli_configuration_details) {
      const { name, agent, flags } = props.cli_configuration_details
      const is_unnamed = !name || /^\(\d+\)$/.test(name.trim())
      const title = is_unnamed ? agent : name.replace(/ \(\d+\)$/, '')
      const details = is_unnamed
        ? ([flags].filter(Boolean) as string[])
        : ([agent, flags].filter(Boolean) as string[])
      return {
        title,
        details
      }
    }
    if (props.web_configuration_details) {
      const { name, chatbot, model, reasoning_effort } =
        props.web_configuration_details
      const is_unnamed = !name || /^\(\d+\)$/.test(name.trim())
      const title = is_unnamed ? chatbot : name.replace(/ \(\d+\)$/, '')
      const chatbot_key = chatbot as keyof typeof CHATBOTS
      const model_display_name =
        model && CHATBOTS[chatbot_key]
          ? CHATBOTS[chatbot_key].models?.[model]?.label || model
          : model
      const details = is_unnamed
        ? ([model_display_name, reasoning_effort].filter(Boolean) as string[])
        : ([chatbot, model_display_name, reasoning_effort].filter(
            Boolean
          ) as string[])
      return {
        title,
        details,
        chatbot: chatbot_key
      }
    }
    return null
  }, [
    props.api_configuration_details,
    props.cli_configuration_details,
    props.web_configuration_details
  ])

  const has_stats = total_lines_added > 0 || total_lines_removed > 0
  const has_footer =
    files_in_code_review.length > 0 && (configuration !== null || has_stats)

  const render_empty_state = () => {
    const message = props.translations.empty_state
    const match = message.match(/^(.*)\[(.*?)\](.*)$/)
    if (!match) {
      return message
    }
    const [, before, link_text, after] = match
    return (
      <>
        {before}
        {props.on_run_agent ? (
          <a
            href="#"
            className={styles['empty__link']}
            onClick={(e) => {
              e.preventDefault()
              props.on_run_agent?.()
            }}
          >
            {link_text}
          </a>
        ) : (
          link_text
        )}
        {after}
      </>
    )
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
        <div className={styles.content}>
          {(description || files_in_code_review.length > 0) && (
            <div className={styles['description-section']}>
              <Textarea
                className={cn(
                  styles.description,
                  get_description_font_size_class(description)
                )}
                value={description}
                on_change={handle_description_change}
                placeholder={props.translations.no_description}
                min_rows={1}
                action={
                  (simplified_instructions &&
                    description !== simplified_instructions) ||
                  files_in_code_review.length > 0 ? (
                    <>
                      {simplified_instructions &&
                        description !== simplified_instructions && (
                          <TextareaActionButton
                            codicon_icon="discard"
                            title={props.translations.restore_original}
                            on_click={() =>
                              handle_description_change(simplified_instructions)
                            }
                            style={{ marginTop: '3px' }}
                          />
                        )}
                      {files_in_code_review.length > 0 && (
                        <TextareaActionButton
                          codicon_icon="wand"
                          title={props.translations.generate}
                          on_click={props.on_generate_code_review_description}
                          style={{ marginTop: '3px' }}
                        />
                      )}
                    </>
                  ) : undefined
                }
              />
            </div>
          )}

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
                    <span
                      className={styles['fix-all-progress__header__status']}
                    >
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
                files_in_code_review.length > 1
                  ? props.translations.files_failed_to_apply_changes
                      .replace('{error_count}', String(error_count))
                      .replace(
                        '{total_count}',
                        String(files_in_code_review.length)
                      )
                  : props.translations.failed_to_apply_changes_to_file
              }
              actions={
                !props.is_from_agentic_cli && !props.is_from_code_review_command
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
                          const files_to_fix = files_in_code_review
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
                    String(files_in_code_review.length)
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
                      is_from_code_review_command={
                        props.is_from_code_review_command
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
          {files_in_code_review.length === 0 && (
            <div className={styles.empty}>
              <h2 className={styles['empty__heading']}>
                {props.translations.empty_state_heading}
              </h2>
              <div>{render_empty_state()}</div>
            </div>
          )}
        </div>
        {has_footer && (
          <div className={styles.footer}>
            {configuration && (
              <div
                className={styles.footer__configuration}
                title={[configuration.title, ...configuration.details].join(
                  ' · '
                )}
              >
                {configuration.chatbot && (
                  <div className={styles.footer__configuration__icon}>
                    <ChatbotIcon chatbot={configuration.chatbot} />
                  </div>
                )}
                <div className={styles.footer__configuration__text}>
                  <span>{configuration.title}</span>
                  {configuration.details.length > 0 && (
                    <span>{configuration.details.join(' · ')}</span>
                  )}
                </div>
              </div>
            )}
            {has_stats && (
              <div className={styles.footer__stats}>
                <span className={styles.footer__stats__added}>
                  +{total_lines_added}
                </span>
                <span className={styles.footer__stats__removed}>
                  -{total_lines_removed}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </Scrollable>
  )
}
