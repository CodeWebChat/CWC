import { useState, useEffect } from 'react'
import { BackendMessage } from '../../types/messages'
import { StashedChangesItem } from '@shared/types/stashed-changes-item'
import { post_message } from '../utils/post-message'

export const use_stashed_changes = (vscode: any) => {
  const [stashed_changes, set_stashed_changes] = useState<StashedChangesItem[]>(
    []
  )
  const [
    selected_history_item_created_at,
    set_selected_history_item_created_at
  ] = useState<number>()

  const handle_remove_stashed_changes_item = (created_at?: number) => {
    if (created_at) {
      set_stashed_changes((prev) =>
        prev.filter((i) => i.created_at !== created_at)
      )
      post_message(vscode, {
        command: 'REMOVE_STASHED_CHANGES_ITEM',
        created_at
      })
    }
  }

  useEffect(() => {
    const handle_message = (event: MessageEvent<BackendMessage>) => {
      const message = event.data
      if (message.command === 'STASHED_CHANGES') {
        set_stashed_changes(message.history)
      } else if (message.command === 'REVIEW_CHANGES_STARTED') {
        if (message.created_at) {
          set_selected_history_item_created_at(message.created_at)
        }
      }
    }

    window.addEventListener('message', handle_message)
    post_message(vscode, { command: 'GET_STASHED_CHANGES' })

    return () => window.removeEventListener('message', handle_message)
  }, [])

  return {
    stashed_changes,
    set_stashed_changes,
    selected_history_item_created_at,
    set_selected_history_item_created_at,
    handle_remove_stashed_changes_item
  }
}
