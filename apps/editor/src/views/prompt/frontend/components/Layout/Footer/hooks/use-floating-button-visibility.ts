import { useEffect, useRef, useState } from 'react'

const HIDE_TIMEOUT = 2000

export const use_floating_button_visibility = (is_home_active?: boolean) => {
  const [is_visible, set_is_visible] = useState(false)
  const hide_timeout_ref = useRef<ReturnType<typeof setTimeout> | null>(null)

  const clear_hide_timeout = () => {
    if (hide_timeout_ref.current) {
      clearTimeout(hide_timeout_ref.current)
      hide_timeout_ref.current = null
    }
  }

  const handle_mouse_enter = () => {
    clear_hide_timeout()
    set_is_visible(true)
  }

  const handle_mouse_leave = () => {
    clear_hide_timeout()
    hide_timeout_ref.current = setTimeout(() => {
      set_is_visible(false)
    }, HIDE_TIMEOUT)
  }

  useEffect(() => {
    clear_hide_timeout()
    set_is_visible(false)
  }, [is_home_active])

  useEffect(() => {
    return () => {
      clear_hide_timeout()
    }
  }, [])

  const is_hidden = !is_home_active && !is_visible

  return {
    is_hidden,
    handle_mouse_enter,
    handle_mouse_leave
  }
}
