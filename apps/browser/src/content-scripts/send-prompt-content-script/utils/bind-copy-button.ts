import { show_response_ready_notification } from './show-response-ready-notification'
import { session_state } from './session-state'
import { Message } from '@/types/messages'

const bound_elements = new WeakSet<Element>()

const SCROLL_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  ' '
])

let user_has_scrolled = false
let scroll_listeners_attached = false

const mark_user_scrolled = (e: Event) => {
  if (e.isTrusted) {
    user_has_scrolled = true
  }
}

const handle_keydown = (e: KeyboardEvent) => {
  if (!e.isTrusted || !SCROLL_KEYS.has(e.key)) return
  const target = e.target as HTMLElement | null
  if (
    target &&
    (target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable ||
      (e.key === ' ' && target.tagName === 'BUTTON'))
  ) {
    return
  }
  user_has_scrolled = true
}

const handle_mousedown = (e: MouseEvent) => {
  if (!e.isTrusted) return
  const target = e.target as HTMLElement | null
  if (!target) return

  if (target === document.documentElement || target === document.body) {
    if (
      e.clientX >= document.documentElement.clientWidth ||
      e.clientY >= document.documentElement.clientHeight
    ) {
      user_has_scrolled = true
    }
    return
  }

  const rect = target.getBoundingClientRect()
  const on_vertical_scrollbar =
    target.scrollHeight > target.clientHeight &&
    e.clientX >= rect.left + target.clientLeft + target.clientWidth &&
    e.clientX <= rect.right
  const on_horizontal_scrollbar =
    target.scrollWidth > target.clientWidth &&
    e.clientY >= rect.top + target.clientTop + target.clientHeight &&
    e.clientY <= rect.bottom

  if (on_vertical_scrollbar || on_horizontal_scrollbar) {
    user_has_scrolled = true
  }
}

const ensure_user_scroll_listeners = () => {
  if (scroll_listeners_attached) return
  scroll_listeners_attached = true

  window.addEventListener('wheel', mark_user_scrolled, {
    capture: true,
    passive: true
  })
  window.addEventListener('touchmove', mark_user_scrolled, {
    capture: true,
    passive: true
  })
  window.addEventListener('keydown', handle_keydown, {
    capture: true,
    passive: true
  })
  window.addEventListener('mousedown', handle_mousedown, {
    capture: true,
    passive: true
  })
}

export const reset_user_scroll = () => {
  ensure_user_scroll_listeners()
  user_has_scrolled = false
}

const trigger_apply = (params: {
  client_id: string
  instructions?: string
}) => {
  let client_id = params.client_id
  let instructions = params.instructions
  let web_configuration_details = undefined

  try {
    if (session_state) {
      if (session_state.client_id !== undefined) {
        client_id = session_state.client_id
        instructions = session_state.instructions
        web_configuration_details = session_state.web_configuration_details
      }
    }
  } catch (error) {
    console.error('Error reading CWC session data', error)
  }

  chrome.runtime
    .sendMessage<Message>({
      action: 'apply-response',
      client_id,
      instructions,
      web_configuration_details
    })
    .catch((e) => console.debug('Failed to send apply-response message', e))
}

export const wait_for_copy_and_apply = (params: {
  client_id: string
  instructions?: string
}) => {
  let triggered = false

  const finish = () => {
    if (triggered) return
    triggered = true
    observer.disconnect()

    setTimeout(() => {
      trigger_apply(params)
    }, 500)
  }

  const observer = new MutationObserver(() => {
    finish()
  })

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true
  })
}

export const bind_copy_button = (params: {
  client_id: string
  instructions?: string
  footer: Element
  get_copy_button: (footer: Element) => HTMLElement | null | undefined
}) => {
  const copy_button = params.get_copy_button(params.footer)

  if (!copy_button) return

  if (bound_elements.has(copy_button)) return
  bound_elements.add(copy_button)

  copy_button.addEventListener('click', () => {
    wait_for_copy_and_apply(params)
  })

  copy_button.focus({ preventScroll: true, focusVisible: true })
  if (!user_has_scrolled) {
    copy_button.scrollIntoView({
      behavior: 'smooth',
      block: 'center'
    })
  }
}

let active_observer: MutationObserver | null = null

export const observe_for_responses = (params: {
  chatbot_name: string
  is_generating: () => boolean
  footer_selector: string
  bind_buttons?: (footer: Element) => void
}) => {
  if (active_observer) {
    active_observer.disconnect()
  }

  reset_user_scroll()

  let has_notified_response_ready = true

  const observer = new MutationObserver(() => {
    if (params.is_generating()) {
      if (has_notified_response_ready) {
        has_notified_response_ready = false
        reset_user_scroll()
      }
      return
    }

    if (!has_notified_response_ready) {
      has_notified_response_ready = true
      show_response_ready_notification({ chatbot_name: params.chatbot_name })
    }

    if (!params.bind_buttons) {
      return
    }

    const all_footers = document.querySelectorAll(params.footer_selector)
    if (all_footers.length === 0) {
      return
    }

    all_footers.forEach((footer) => {
      params.bind_buttons!(footer)
    })
  })

  active_observer = observer

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    characterData: true
  })
}
