import { Chatbot } from '../types/chatbot'
import { CHATBOTS } from '@shared/constants/chatbots'
import { show_response_ready_notification } from '../utils/show-response-ready-notification'
import { bind_copy_button, reset_user_scroll } from '../utils/bind-copy-button'
import { report_initialization_error } from '../utils/report-initialization-error'

let active_ai_studio_observer: MutationObserver | null = null

export const ai_studio: Chatbot = {
  wait_until_ready: async () => {
    await new Promise((resolve) => {
      const check_for_element = () => {
        if (!document.querySelector('ms-zero-state')) {
          setTimeout(check_for_element, 100)
          return
        }
        if (window.innerWidth <= 960) {
          if (document.querySelector('button.runsettings-toggle-button')) {
            resolve(null)
          } else {
            setTimeout(check_for_element, 100)
          }
        } else {
          if (document.querySelector('button.model-selector-card')) {
            resolve(null)
          } else {
            setTimeout(check_for_element, 100)
          }
        }
      }
      check_for_element()
    })
  },
  enter_system_instructions: async (chat) => {
    if (!chat.system_instructions) return
    await open_panel()
    const system_instructions_button = document.querySelector(
      'button[data-test-system-instructions-card]'
    ) as HTMLButtonElement
    if (!system_instructions_button) {
      report_initialization_error({
        function_name: 'enter_system_instructions',
        log_message: 'System instructions button not found'
      })
      return
    }

    system_instructions_button.click()
    await new Promise((r) => requestAnimationFrame(r))

    const close_button = document.querySelector(
      'mat-dialog-container button[data-test-close-button]'
    ) as HTMLButtonElement
    if (!close_button) {
      report_initialization_error({
        function_name: 'enter_system_instructions',
        log_message: 'Close button for system instructions dialog not found'
      })
      return
    }

    const panel = document.querySelector(
      'ms-system-instructions'
    ) as HTMLDivElement
    if (!panel) {
      report_initialization_error({
        function_name: 'enter_system_instructions',
        log_message: 'System instructions panel not found'
      })
      return
    }

    const textarea = panel.querySelector('textarea') as HTMLTextAreaElement
    if (!textarea) {
      report_initialization_error({
        function_name: 'enter_system_instructions',
        log_message: 'System instructions textarea not found'
      })
      return
    }

    textarea.value = chat.system_instructions
    textarea.dispatchEvent(new Event('input', { bubbles: true }))

    close_button.click()
    await new Promise((r) => requestAnimationFrame(r))
  },
  set_options: async (chat) => {
    const options = chat.options
    if (!options) return
    const settings_items = Array.from(
      document.querySelectorAll('div.settings-item')
    )
    const tools = settings_items.find((item) => {
      const title_element = item.querySelector('p.group-title')
      return title_element && title_element.textContent?.trim() === 'Tools'
    })

    if (tools && !tools.classList.contains('expanded')) {
      ;(tools as HTMLElement).click()
      await new Promise((r) => requestAnimationFrame(r))
    }
    const supported_options = CHATBOTS['AI Studio'].supported_options

    if (options.includes('hide-panel') && supported_options?.['hide-panel']) {
      sessionStorage.setItem('should-hide-panel', 'true')
    }

    if (supported_options?.['grounding-with-google-search']) {
      const grounding_button = document.querySelector(
        'div[data-test-id="searchAsAToolTooltip"] button'
      ) as HTMLElement
      if (!grounding_button) {
        report_initialization_error({
          function_name: 'set_options',
          log_message: 'Grounding with Google Search button not found'
        })
        return
      }
      const is_checked =
        grounding_button.getAttribute('aria-checked') === 'true'
      const should_be_checked = options.includes('grounding-with-google-search')
      if (is_checked !== should_be_checked) {
        grounding_button.click()
      }
    }

    if (options.includes('url-context') && supported_options?.['url-context']) {
      const url_context_button = document.querySelector(
        'div[data-test-id="browseAsAToolTooltip"] button'
      ) as HTMLElement
      if (!url_context_button) {
        report_initialization_error({
          function_name: 'set_options',
          log_message: 'URL context button not found'
        })
        return
      }
      url_context_button.click()
    }
    await new Promise((r) => requestAnimationFrame(r))
  },
  set_reasoning_effort: async (chat) => {
    const reasoning_effort = chat.reasoning_effort
    if (!reasoning_effort) return

    await open_panel()

    const thinking_level_setting = document.querySelector(
      'ms-thinking-level-setting mat-form-field > div'
    ) as HTMLElement

    if (!thinking_level_setting) {
      report_initialization_error({
        function_name: 'set_reasoning_effort',
        log_message: 'Thinking level setting element not found'
      })
      return
    }

    thinking_level_setting.click()
    await new Promise((r) => requestAnimationFrame(r))

    const options_container = document.querySelector('div[role="listbox"]')
    if (!options_container) {
      report_initialization_error({
        function_name: 'set_reasoning_effort',
        log_message: 'Reasoning effort options container not found'
      })
      return
    }

    const target_label =
      reasoning_effort.charAt(0).toUpperCase() + reasoning_effort.slice(1)

    const options = Array.from(
      options_container.querySelectorAll('mat-option')
    ) as HTMLElement[]

    for (const option of options) {
      const label = option.textContent?.trim()
      if (label === target_label) {
        option.click()
        break
      }
    }

    await new Promise((r) => requestAnimationFrame(r))
  },
  enter_message: async (params) => {
    const input_element = document.querySelector(
      'textarea[formcontrolname="promptText"]'
    ) as HTMLTextAreaElement
    if (!input_element) {
      report_initialization_error({
        function_name: 'enter_message',
        log_message: 'Message input textarea not found'
      })
      return
    }
    input_element.value = params.message
    input_element.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise((r) => requestAnimationFrame(r))
    await new Promise((resolve) => {
      const check = () => {
        const token_count_value = document.querySelector(
          'span.v3-token-count-value'
        )
        const text = token_count_value?.textContent?.trim()
        if (!text || (text && text.startsWith('0'))) {
          setTimeout(check, 100)
        } else {
          resolve(null)
        }
      }
      check()
    })

    await close_panel()
  },
  setup_observer: (params) => {
    if (active_ai_studio_observer) {
      active_ai_studio_observer.disconnect()
    }

    reset_user_scroll()

    // AI Studio is quite sluggish with showing already generated tokens,
    // therefore we handle waiting for finished response differently than
    // in other chatbots.
    let debounce_timer: NodeJS.Timeout
    const observer = new MutationObserver(() => {
      clearTimeout(debounce_timer)
      debounce_timer = setTimeout(() => {
        const all_footers = document.querySelectorAll(
          'ms-chat-turn div[role="toolbar"]'
        )
        all_footers.forEach((footer) => {
          const has_thumb_up =
            footer.querySelector('button[iconname="thumb_up"]') ||
            Array.from(footer.querySelectorAll('button span')).some(
              (span) => span.textContent?.trim() === 'thumb_up'
            )
          if (has_thumb_up) {
            const has_been_processed = footer.hasAttribute('data-cwc-processed')
            if (!has_been_processed) {
              show_response_ready_notification({ chatbot_name: 'AI Studio' })
              footer.setAttribute('data-cwc-processed', 'true')
            }

            if (params.bind_copy) {
              bind_copy_button({
                client_id: params.client_id,
                instructions: params.instructions,
                footer,
                get_copy_button: (f) => {
                  const copy_button = f.querySelector(
                    'button.copy-turn-button'
                  ) as HTMLElement
                  if (!copy_button) {
                    report_initialization_error({
                      function_name: 'ai_studio.get_copy_button',
                      log_message: 'Copy button not found'
                    })
                    return null
                  }
                  return copy_button
                }
              })
            }
          }
        })
      }, 100)
    })

    active_ai_studio_observer = observer

    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      characterData: true
    })
  }
}

const open_panel = async () => {
  if (window.innerWidth <= 960) {
    if (document.querySelector('ms-right-side-panel > div')) return

    const tune_button = document.querySelector(
      'button.runsettings-toggle-button'
    ) as HTMLButtonElement
    if (!tune_button) {
      report_initialization_error({
        function_name: 'open_panel',
        log_message: 'Tune button not found'
      })
      return
    }
    tune_button.click()
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

const close_panel = async () => {
  if (window.innerWidth <= 960) {
    if (!document.querySelector('ms-right-side-panel > div')) return

    const close_button = document.querySelector(
      'ms-run-settings button[iconname="close"]'
    ) as HTMLButtonElement
    if (!close_button) {
      report_initialization_error({
        function_name: 'close_panel',
        log_message: 'Close button for settings panel not found'
      })
      return
    }
    close_button.click()
  } else {
    if (sessionStorage.getItem('should-hide-panel') === 'true') {
      const close_button = document.querySelector(
        'ms-run-settings button[iconname="close"]'
      ) as HTMLButtonElement
      if (!close_button) {
        report_initialization_error({
          function_name: 'close_panel',
          log_message: 'Close button for settings panel not found'
        })
        return
      }
      close_button.click()
    }
  }
  await new Promise((r) => requestAnimationFrame(r))
}
