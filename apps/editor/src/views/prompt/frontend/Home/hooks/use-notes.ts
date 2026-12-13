import { useState, useEffect, useRef } from 'react'
import { BackendMessage } from '../../../types/messages'
import { post_message } from '../../utils/post-message'

export const use_notes = (vscode: any) => {
  const [notes, set_notes] = useState<Record<string, string>>({})
  const notes_ref = useRef<Record<string, string>>({})
  const is_dirty_ref = useRef(false)

  useEffect(() => {
    const handle_message = (event: MessageEvent<BackendMessage>) => {
      const message = event.data
      if (message.command === 'NOTES') {
        notes_ref.current = message.notes
        is_dirty_ref.current = false
        set_notes(message.notes)
      }
    }

    window.addEventListener('message', handle_message)
    post_message(vscode, { command: 'GET_NOTES' })

    return () => window.removeEventListener('message', handle_message)
  }, [])

  const handle_note_change = (root: string, note_text: string) => {
    const new_notes = { ...notes_ref.current, [root]: note_text }
    notes_ref.current = new_notes
    is_dirty_ref.current = true
    set_notes(new_notes)
  }

  const handle_note_blur = () => {
    if (!is_dirty_ref.current) return
    is_dirty_ref.current = false
    post_message(vscode, {
      command: 'SAVE_NOTES',
      notes: notes_ref.current
    })
  }

  return {
    notes,
    handle_note_change,
    handle_note_blur
  }
}
