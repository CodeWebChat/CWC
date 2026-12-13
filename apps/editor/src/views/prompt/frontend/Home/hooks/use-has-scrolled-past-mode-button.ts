import { useState, useRef, useCallback, useEffect } from 'react'

export const use_has_scrolled_past_target_button = (
  is_active: boolean,
  is_landscape: boolean
) => {
  const [state, set_state] = useState<'normal' | 'sticky'>('normal')
  const [should_transition, set_should_transition] = useState(false)
  const normal_height = useRef(0)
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

      const m_height = target_ref.current?.offsetHeight || 0

      if (m_height === 0) return

      if (!has_scrolled_past_target_button) {
        normal_height.current = m_height
      }

      const height_to_use = has_scrolled_past_target_button
        ? normal_height.current
        : m_height
      const is_past = top > height_to_use + 4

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
    [has_scrolled_past_target_button, is_active, is_landscape]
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
