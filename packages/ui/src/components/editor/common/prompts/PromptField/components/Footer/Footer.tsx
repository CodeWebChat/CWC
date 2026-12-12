import { useRef, useEffect, useState, RefObject } from 'react'
import cn from '@shared/utils/classnames'
import styles from './Footer.module.scss'
import { Icon } from '../../../../Icon'
import { DropdownMenu } from '../../../../DropdownMenu'
import { Tooltip } from '../../../../Tooltip'
import { KeycapWrapper } from '../../../../../prompt-view/KeycapWrapper'
import type { PromptField, EditFormat } from '../../PromptField'

type Props = {
  prompt_field_props: PromptField.Props
  input_ref: RefObject<HTMLDivElement>
  is_mac: boolean
  is_alt_pressed: boolean
  is_dropdown_open: boolean
  toggle_dropdown: () => void
  close_dropdown: () => void
  dropdown_ref: RefObject<HTMLDivElement>
  handle_submit: (e: any) => void
  handle_copy_click: () => void
  handle_select_click: () => void
}

export const Footer: React.FC<Props> = (props) => {
  const [show_submit_tooltip, set_show_submit_tooltip] = useState(false)
  const [is_recording_hovered, set_is_recording_hovered] = useState(false)
  const [is_edit_format_hovered, set_is_edit_format_hovered] = useState(false)
  const [
    is_terminal_interactivity_hovered,
    set_is_terminal_interactivity_hovered
  ] = useState(false)
  const [hovered_left_action, set_hovered_left_action] = useState<
    'at' | 'hash' | 'slash' | null
  >(null)

  const chevron_button_ref = useRef<HTMLButtonElement>(null)
  const disconnected_chevron_button_ref = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const has_submit_button =
      !props.prompt_field_props.is_copy_only &&
      (!props.prompt_field_props.is_web_target ||
        (props.prompt_field_props.is_web_target &&
          props.prompt_field_props.is_connected)) &&
      !props.prompt_field_props.is_recording &&
      !!props.prompt_field_props.value

    if (!has_submit_button) {
      set_show_submit_tooltip(false)
    }
  }, [
    props.prompt_field_props.value,
    props.prompt_field_props.is_recording,
    props.prompt_field_props.is_web_target,
    props.prompt_field_props.is_connected,
    props.prompt_field_props.is_copy_only
  ])

  useEffect(() => {
    const has_mic_button =
      props.prompt_field_props.is_recording || !props.prompt_field_props.value

    if (!has_mic_button) {
      set_is_recording_hovered(false)
    }
  }, [
    props.prompt_field_props.value,
    props.prompt_field_props.is_recording,
    props.prompt_field_props.is_web_target,
    props.prompt_field_props.is_connected
  ])

  const has_context = (props.prompt_field_props.selected_files?.length ?? 0) > 0

  const primary_dropdown_items = [
    ...(!props.prompt_field_props.value &&
    props.prompt_field_props.target === 'WEB' &&
    has_context
      ? [
          {
            label: props.prompt_field_props.translations.send,
            shortcut: props.is_mac
              ? props.prompt_field_props.send_with_shift_enter
                ? '⇧↩'
                : '↩'
              : props.prompt_field_props.send_with_shift_enter
                ? 'Shift+Enter'
                : 'Enter',
            on_click: () => {
              props.handle_submit({
                stopPropagation: () => {}
              } as any)
              props.close_dropdown()
            }
          }
        ]
      : []),
    ...(props.prompt_field_props.value ||
    (props.prompt_field_props.target === 'WEB' && has_context)
      ? [
          {
            label: props.prompt_field_props.translations.send_with_ellipsis,
            shortcut: props.is_mac
              ? props.prompt_field_props.send_with_shift_enter
                ? '⇧⌘↩'
                : '⌘↩'
              : props.prompt_field_props.send_with_shift_enter
                ? 'Ctrl+Shift+Enter'
                : 'Ctrl+Enter',
            on_click: props.handle_select_click
          }
        ]
      : []),
    ...(props.prompt_field_props.target === 'WEB' &&
    (props.prompt_field_props.value || has_context)
      ? [
          {
            label: props.prompt_field_props.translations.copy_prompt,
            shortcut: props.is_mac ? '⌘C' : 'Ctrl+C',
            on_click: props.handle_copy_click
          }
        ]
      : []),

    ...(props.prompt_field_props.value
      ? [
          {
            label: props.prompt_field_props.translations.voice_input,
            shortcut: props.is_mac ? '⇧⌘Space' : 'Ctrl+Shift+Space',
            on_click: () => {
              props.prompt_field_props.on_recording_started()
              props.close_dropdown()
            }
          }
        ]
      : []),

    {
      label: props.prompt_field_props.translations.preview_prompt,
      on_click: () => {
        props.prompt_field_props.on_preview_prompt?.()
        props.close_dropdown()
      }
    }
  ]

  const disconnected_dropdown_items = [
    ...(!props.prompt_field_props.value && has_context
      ? [
          {
            label: props.prompt_field_props.translations.copy_prompt,
            shortcut: props.is_mac ? '⌘C' : 'Ctrl+C',
            on_click: props.handle_copy_click
          }
        ]
      : []),

    ...(props.prompt_field_props.value
      ? [
          {
            label: props.prompt_field_props.translations.voice_input,
            shortcut: props.is_mac ? '⇧⌘Space' : 'Ctrl+Shift+Space',
            on_click: () => {
              props.prompt_field_props.on_recording_started()
              props.close_dropdown()
            }
          }
        ]
      : []),
    {
      label: props.prompt_field_props.translations.preview_prompt,
      on_click: () => {
        props.prompt_field_props.on_preview_prompt?.()
        props.close_dropdown()
      }
    }
  ]

  return (
    <div
      className={styles.footer}
      onClick={() => {
        if (props.input_ref.current) {
          props.input_ref.current.focus()
          const selection = window.getSelection()
          if (selection) {
            const range = document.createRange()
            range.selectNodeContents(props.input_ref.current)
            if (!props.prompt_field_props.value) {
              range.collapse(true)
            }
            selection.removeAllRanges()
            selection.addRange(range)
          }
        }
      }}
    >
      {hovered_left_action === 'at' && (
        <Tooltip
          message={props.prompt_field_props.translations.reference_file}
          align="left"
          offset={9}
        />
      )}
      {hovered_left_action === 'hash' && (
        <Tooltip
          message={props.prompt_field_props.translations.insert_symbol}
          align="left"
          offset={28}
        />
      )}
      {hovered_left_action === 'slash' && (
        <Tooltip
          message={props.prompt_field_props.translations.use_template}
          align="left"
          offset={48}
        />
      )}
      {show_submit_tooltip && (
        <Tooltip
          message={
            props.prompt_field_props.last_choice_tooltip
              ? `${props.prompt_field_props.translations.send_with} ${props.prompt_field_props.last_choice_tooltip.name}`
              : props.prompt_field_props.translations.send_with_ellipsis
          }
          details={props.prompt_field_props.last_choice_tooltip?.details}
          offset={28}
          align="right"
        />
      )}
      {is_recording_hovered && (
        <Tooltip
          message={
            props.prompt_field_props.is_recording
              ? props.prompt_field_props.translations.stop_recording
              : props.prompt_field_props.translations.voice_input
          }
          details={
            !props.prompt_field_props.is_recording
              ? props.is_mac
                ? '⇧⌘Space'
                : 'Ctrl+Shift+Space'
              : undefined
          }
          offset={28}
          align="right"
        />
      )}
      <div
        className={styles.footer__left}
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        <button
          onClick={() => {
            props.prompt_field_props.on_at_sign_click()
          }}
          className={cn(styles['footer__left__button'])}
          onMouseEnter={() => set_hovered_left_action('at')}
          onMouseLeave={() => set_hovered_left_action(null)}
        >
          <Icon variant="AT_SIGN" />
        </button>
        <button
          onClick={props.prompt_field_props.on_hash_sign_click}
          className={cn(styles['footer__left__button'])}
          onMouseEnter={() => set_hovered_left_action('hash')}
          onMouseLeave={() => set_hovered_left_action(null)}
        >
          <Icon variant="HASH_SIGN" />
        </button>
        <button
          onClick={props.prompt_field_props.on_slash_click}
          className={cn(styles['footer__left__button'])}
          onMouseEnter={() => set_hovered_left_action('slash')}
          onMouseLeave={() => set_hovered_left_action(null)}
        >
          <Icon variant="SLASH" />
        </button>
        <span className={styles.icon}></span>
      </div>
      <div
        className={styles.footer__right}
        onClick={(e) => {
          e.stopPropagation()
        }}
      >
        {props.prompt_field_props.show_edit_format_selector &&
          props.prompt_field_props.edit_format && (
            <div className={styles['footer__right__setting']}>
              {is_edit_format_hovered && (
                <Tooltip
                  message={props.prompt_field_props.translations.edit_format}
                  align="center"
                  translate={{ y: -6 }}
                />
              )}

              <button
                className={cn(styles['footer__right__setting__button'], {
                  [styles['footer__right__setting__button--alt-pressed']]:
                    props.is_alt_pressed
                })}
                onClick={() =>
                  props.prompt_field_props.on_edit_format_change?.()
                }
                onMouseEnter={() => set_is_edit_format_hovered(true)}
                onMouseLeave={() => set_is_edit_format_hovered(false)}
              >
                {props.is_alt_pressed ? (
                  <span className={styles['footer__right__setting__keycaps']}>
                    <KeycapWrapper
                      char={
                        props.prompt_field_props.edit_format !== 'whole'
                          ? 'W'
                          : undefined
                      }
                    >
                      <span
                        className={cn(
                          styles['footer__right__setting__keycap'],
                          {
                            [styles['footer__right__setting__keycap--active']]:
                              props.prompt_field_props.edit_format === 'whole'
                          }
                        )}
                        style={{
                          visibility:
                            props.prompt_field_props.edit_format !== 'whole'
                              ? 'hidden'
                              : undefined
                        }}
                      >
                        W
                      </span>
                    </KeycapWrapper>
                    <KeycapWrapper
                      char={
                        props.prompt_field_props.edit_format !==
                        'search-replace'
                          ? 'S'
                          : undefined
                      }
                    >
                      <span
                        className={cn(
                          styles['footer__right__setting__keycap'],
                          {
                            [styles['footer__right__setting__keycap--active']]:
                              props.prompt_field_props.edit_format ===
                              'search-replace'
                          }
                        )}
                        style={{
                          visibility:
                            props.prompt_field_props.edit_format !==
                            'search-replace'
                              ? 'hidden'
                              : undefined
                        }}
                      >
                        S
                      </span>
                    </KeycapWrapper>
                    <KeycapWrapper
                      char={
                        props.prompt_field_props.edit_format !== 'diff'
                          ? 'D'
                          : undefined
                      }
                    >
                      <span
                        className={cn(
                          styles['footer__right__setting__keycap'],
                          {
                            [styles['footer__right__setting__keycap--active']]:
                              props.prompt_field_props.edit_format === 'diff'
                          }
                        )}
                        style={{
                          visibility:
                            props.prompt_field_props.edit_format !== 'diff'
                              ? 'hidden'
                              : undefined
                        }}
                      >
                        D
                      </span>
                    </KeycapWrapper>
                    <KeycapWrapper
                      char={
                        props.prompt_field_props.edit_format !== 'truncated'
                          ? 'T'
                          : undefined
                      }
                    >
                      <span
                        className={cn(
                          styles['footer__right__setting__keycap'],
                          {
                            [styles['footer__right__setting__keycap--active']]:
                              props.prompt_field_props.edit_format ===
                              'truncated'
                          }
                        )}
                        style={{
                          visibility:
                            props.prompt_field_props.edit_format !== 'truncated'
                              ? 'hidden'
                              : undefined
                        }}
                      >
                        T
                      </span>
                    </KeycapWrapper>
                  </span>
                ) : (
                  <span className={styles['footer__right__setting__text']}>
                    {
                      {
                        whole:
                          props.prompt_field_props.translations
                            .edit_format_whole,
                        'search-replace':
                          props.prompt_field_props.translations
                            .edit_format_search_replace,
                        diff: props.prompt_field_props.translations
                          .edit_format_diff,
                        truncated:
                          props.prompt_field_props.translations
                            .edit_format_truncated
                      }[props.prompt_field_props.edit_format as EditFormat]
                    }
                  </span>
                )}
              </button>
            </div>
          )}

        {props.prompt_field_props.show_terminal_interactivity_selector &&
          props.prompt_field_props.terminal_interactivity && (
            <div className={styles['footer__right__setting']}>
              {is_terminal_interactivity_hovered && (
                <Tooltip
                  message={
                    props.prompt_field_props.translations.terminal_interactivity
                  }
                  align="center"
                  translate={{ y: -6 }}
                />
              )}
              <button
                className={cn(styles['footer__right__setting__button'], {
                  [styles['footer__right__setting__button--alt-pressed']]:
                    props.is_alt_pressed &&
                    !props.prompt_field_props.is_terminal_interactivity_disabled
                })}
                onClick={() => {
                  if (
                    !props.prompt_field_props.is_terminal_interactivity_disabled
                  ) {
                    props.prompt_field_props.on_terminal_interactivity_change?.()
                  }
                }}
                onMouseEnter={() => set_is_terminal_interactivity_hovered(true)}
                onMouseLeave={() =>
                  set_is_terminal_interactivity_hovered(false)
                }
                disabled={
                  props.prompt_field_props.is_terminal_interactivity_disabled
                }
              >
                {props.is_alt_pressed &&
                !props.prompt_field_props.is_terminal_interactivity_disabled ? (
                  <span className={styles['footer__right__setting__keycaps']}>
                    <KeycapWrapper
                      char={
                        props.prompt_field_props.terminal_interactivity !==
                        'interactive'
                          ? 'I'
                          : undefined
                      }
                    >
                      <span
                        className={cn(
                          styles['footer__right__setting__keycap'],
                          {
                            [styles['footer__right__setting__keycap--active']]:
                              props.prompt_field_props
                                .terminal_interactivity === 'interactive'
                          }
                        )}
                        style={{
                          visibility:
                            props.prompt_field_props.terminal_interactivity !==
                            'interactive'
                              ? 'hidden'
                              : undefined
                        }}
                      >
                        I
                      </span>
                    </KeycapWrapper>
                    <KeycapWrapper
                      char={
                        props.prompt_field_props.terminal_interactivity !==
                        'non-interactive'
                          ? 'N'
                          : undefined
                      }
                    >
                      <span
                        className={cn(
                          styles['footer__right__setting__keycap'],
                          {
                            [styles['footer__right__setting__keycap--active']]:
                              props.prompt_field_props
                                .terminal_interactivity === 'non-interactive'
                          }
                        )}
                        style={{
                          visibility:
                            props.prompt_field_props.terminal_interactivity !==
                            'non-interactive'
                              ? 'hidden'
                              : undefined
                        }}
                      >
                        N
                      </span>
                    </KeycapWrapper>
                  </span>
                ) : (
                  <span className={styles['footer__right__setting__text']}>
                    {props.prompt_field_props.terminal_interactivity ===
                    'interactive'
                      ? props.prompt_field_props.translations
                          .terminal_interactivity_interactive
                      : props.prompt_field_props.translations
                          .terminal_interactivity_non_interactive}
                  </span>
                )}
              </button>
            </div>
          )}

        <div
          className={styles['footer__right__submit']}
          ref={props.dropdown_ref}
          onMouseLeave={props.close_dropdown}
        >
          {!props.prompt_field_props.is_copy_only &&
            (!props.prompt_field_props.is_web_target ||
              (props.prompt_field_props.is_web_target &&
                props.prompt_field_props.is_connected)) && (
              <>
                {props.prompt_field_props.is_recording ? (
                  <button
                    className={cn(
                      styles['footer__right__submit__button'],
                      styles['footer__right__submit__button--submit'],
                      styles['footer__right__submit__button--recording'],
                      'codicon',
                      is_recording_hovered
                        ? 'codicon-debug-stop'
                        : 'codicon-mic-filled'
                    )}
                    onClick={(e) => {
                      e.stopPropagation()
                      props.prompt_field_props.on_recording_finished()
                    }}
                    onMouseEnter={() => set_is_recording_hovered(true)}
                    onMouseLeave={() => set_is_recording_hovered(false)}
                  />
                ) : !props.prompt_field_props.value ? (
                  <button
                    className={cn(
                      styles['footer__right__submit__button'],
                      styles['footer__right__submit__button--submit'],
                      'codicon',
                      'codicon-mic'
                    )}
                    onClick={(e) => {
                      e.stopPropagation()
                      props.prompt_field_props.on_recording_started()
                    }}
                    onMouseEnter={() => set_is_recording_hovered(true)}
                    onMouseLeave={() => set_is_recording_hovered(false)}
                  />
                ) : (
                  <button
                    className={cn(
                      styles['footer__right__submit__button'],
                      styles['footer__right__submit__button--submit'],
                      'codicon',
                      'codicon-send'
                    )}
                    onClick={(e) => {
                      props.handle_submit(e as any)
                    }}
                    onMouseEnter={() => set_show_submit_tooltip(true)}
                    onMouseLeave={() => set_show_submit_tooltip(false)}
                  />
                )}
                {primary_dropdown_items.length > 0 && (
                  <>
                    <button
                      ref={chevron_button_ref}
                      className={styles['footer__right__submit__button']}
                      onClick={() => {
                        props.toggle_dropdown()
                      }}
                    >
                      <span
                        className={cn(
                          {
                            [styles['footer__right__submit__button--toggled']]:
                              props.is_dropdown_open
                          },
                          'codicon',
                          'codicon-chevron-down'
                        )}
                      />
                    </button>
                    <DropdownMenu
                      anchor_ref={chevron_button_ref}
                      is_open={props.is_dropdown_open}
                      items={primary_dropdown_items}
                    />
                  </>
                )}
              </>
            )}
          {(props.prompt_field_props.is_copy_only ||
            (props.prompt_field_props.is_web_target &&
              !props.prompt_field_props.is_connected)) && (
            <>
              {props.prompt_field_props.is_recording ? (
                <button
                  className={cn(
                    styles['footer__right__submit__button'],
                    styles['footer__right__submit__button--submit'],
                    styles['footer__right__submit__button--recording'],
                    'codicon',
                    is_recording_hovered
                      ? 'codicon-debug-stop'
                      : 'codicon-mic-filled'
                  )}
                  onClick={(e) => {
                    e.stopPropagation()
                    props.prompt_field_props.on_recording_finished()
                  }}
                  onMouseEnter={() => set_is_recording_hovered(true)}
                  onMouseLeave={() => set_is_recording_hovered(false)}
                />
              ) : !props.prompt_field_props.value ? (
                <button
                  className={cn(
                    styles['footer__right__submit__button'],
                    styles['footer__right__submit__button--submit'],
                    'codicon',
                    'codicon-mic'
                  )}
                  onClick={(e) => {
                    e.stopPropagation()
                    props.prompt_field_props.on_recording_started()
                  }}
                  onMouseEnter={() => set_is_recording_hovered(true)}
                  onMouseLeave={() => set_is_recording_hovered(false)}
                />
              ) : (
                <button
                  className={cn(
                    styles['footer__right__submit__button'],
                    styles['footer__right__submit__button--copy'],
                    'codicon',
                    'codicon-copy'
                  )}
                  onClick={(e) => {
                    e.stopPropagation()
                    props.prompt_field_props.on_copy()
                  }}
                  title={props.prompt_field_props.translations.copy_prompt}
                />
              )}
              {disconnected_dropdown_items.length > 0 && (
                <>
                  <button
                    ref={disconnected_chevron_button_ref}
                    className={styles['footer__right__submit__button']}
                    onClick={() => {
                      props.toggle_dropdown()
                    }}
                  >
                    <span
                      className={cn(
                        {
                          [styles['footer__right__submit__button--toggled']]:
                            props.is_dropdown_open
                        },
                        'codicon',
                        'codicon-chevron-down'
                      )}
                    />
                  </button>
                  <DropdownMenu
                    anchor_ref={disconnected_chevron_button_ref}
                    is_open={props.is_dropdown_open}
                    items={disconnected_dropdown_items}
                  />
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}
