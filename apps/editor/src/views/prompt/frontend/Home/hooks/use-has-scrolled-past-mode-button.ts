import { useState, useRef, useCallback, useEffect } from 'react'

export const use_has_scrolled_past_target_button = (
  is_active: boolean,
  is_landscape: boolean
) => {
  const [state, set_state] = useState<'normal' | 'sticky'>('normal')
  const [should_transition, set_should_transition] = useState(false)
  const target_ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (is_landscape) {
      set_state('normal')
      set_should_transition(false)
    }
  }, [is_landscape])

  const has_scrolled_past_target_button = !is_landscape && state !== 'normal'
  const has_sticky_transition = !is_landscape && should_transition

  const handle_scroll = useCallback(
    (top: number) => {
      if (!is_active || is_landscape) return

      const target_el = target_ref.current
      const m_height = target_el?.offsetHeight || 0

      if (!target_el || m_height === 0) return

      const is_past = top > target_el.offsetTop + m_height + 2

      set_state((prev) => {
        if (!is_past) {
          return 'normal'
        }
        if (prev !== 'sticky') {
          set_should_transition(true)
          return 'sticky'
        }
        return prev
      })
    },
    [is_active, is_landscape]
  )

  const handle_transition_end = useCallback(() => {
    if (state === 'normal') {
      set_should_transition(false)
    }
  }, [state])

  return {
    has_scrolled_past_target_button,
    has_sticky_transition,
    target_ref,
    handle_scroll,
    handle_transition_end
  }
}
