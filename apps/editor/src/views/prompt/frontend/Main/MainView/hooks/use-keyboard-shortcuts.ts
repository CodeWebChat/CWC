import { useEffect } from 'react'
import { use_alt_pressed } from '@/views/prompt/frontend/hooks/use-alt-pressed'
import { PromptType } from '@shared/types/prompt-type'

export const use_keyboard_shortcuts = (params: {
  on_prompt_type_change: (prompt_type: PromptType) => void
  on_show_home: () => void
  on_agentic_search?: () => void
  is_disabled: boolean
}) => {
  const { is_alt_pressed, pressed_keys_ref } = use_alt_pressed()

  useEffect(() => {
    const handle_key_down = (event: KeyboardEvent) => {
      if (params.is_disabled) return

      if (
        event.key === 'Escape' &&
        !event.metaKey &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.shiftKey
      ) {
        params.on_show_home()
      }
    }

    const handle_mouse_up = (event: MouseEvent) => {
      if (params.is_disabled) return

      if (event.button === 3) {
        params.on_show_home()
      }
    }

    window.addEventListener('keydown', handle_key_down)
    window.addEventListener('mouseup', handle_mouse_up)

    return () => {
      window.removeEventListener('keydown', handle_key_down)
      window.removeEventListener('mouseup', handle_mouse_up)
    }
  }, [params.is_disabled, params.on_show_home])

  useEffect(() => {
    const handle_key_down = (event: KeyboardEvent) => {
      if (params.is_disabled) return

      if (
        !event.altKey ||
        !pressed_keys_ref.current.has('AltLeft') ||
        event.shiftKey ||
        event.metaKey ||
        event.ctrlKey
      ) {
        return
      }

      if (event.code === 'KeyE') {
        event.preventDefault()
        params.on_prompt_type_change('edit')
        return
      }

      if (event.code === 'KeyA') {
        event.preventDefault()
        params.on_prompt_type_change('ask')
        return
      }

      if (event.code === 'KeyF') {
        event.preventDefault()
        params.on_agentic_search?.()
        return
      }
    }

    window.addEventListener('keydown', handle_key_down)

    return () => {
      window.removeEventListener('keydown', handle_key_down)
    }
  }, [
    params.on_prompt_type_change,
    params.on_agentic_search,
    params.is_disabled
  ])

  return { is_alt_pressed }
}
