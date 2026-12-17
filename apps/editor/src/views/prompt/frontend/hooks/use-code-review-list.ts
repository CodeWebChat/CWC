import { useState, useEffect } from 'react'
import { BackendMessage } from '../../types/messages'
import { CodeReviewListItem } from '@shared/types/code-review-list-item'
import { post_message } from '../utils/post-message'

export const use_code_review_list = (vscode: any) => {
  const [code_review_list, set_code_review_list] = useState<
    CodeReviewListItem[]
  >([])
  const [
    selected_history_item_created_at,
    set_selected_history_item_created_at
  ] = useState<number>()

  const handle_remove_code_review_list_item = (created_at?: number) => {
    if (created_at) {
      set_code_review_list((prev) =>
        prev.filter((i) => i.created_at !== created_at)
      )
      post_message(vscode, {
        command: 'REMOVE_CODE_REVIEW_LIST_ITEM',
        created_at
      })
    }
  }

  useEffect(() => {
    const handle_message = (event: MessageEvent<BackendMessage>) => {
      const message = event.data
      if (message.command === 'CODE_REVIEW_LIST') {
        set_code_review_list(message.history)
      } else if (message.command === 'CODE_REVIEW_STARTED') {
        if (message.created_at) {
          set_selected_history_item_created_at(message.created_at)
        }
      }
    }

    window.addEventListener('message', handle_message)
    post_message(vscode, { command: 'GET_CODE_REVIEW_LIST' })

    return () => window.removeEventListener('message', handle_message)
  }, [])

  return {
    code_review_list,
    set_code_review_list,
    selected_history_item_created_at,
    set_selected_history_item_created_at,
    handle_remove_code_review_list_item
  }
}
