import { useCallback, useEffect, useState } from 'react'
import { post_message } from '../utils/post-message'
import { BackendMessage, Donation } from '@/views/prompt/types/messages'

export const use_recent_donations = (vscode: any) => {
  const [viewing_donations, set_viewing_donations] = useState(false)
  const [donations, set_donations] = useState<Donation[]>([])
  const [is_fetching, set_is_fetching] = useState(false)
  const [page, set_page] = useState(1)
  const [is_fetching_next, set_is_fetching_next] = useState(false)
  const [has_more, set_has_more] = useState(true)

  useEffect(() => {
    const handle_message = (event: MessageEvent<BackendMessage>) => {
      const message = event.data
      if (message.command === 'DONATIONS') {
        if (message.page === 1) {
          if (!message.error) {
            set_donations(message.donations)
            set_page(2)
            set_has_more(message.has_more)
          }
          set_is_fetching(false)
        } else {
          if (!message.error && message.donations.length > 0) {
            set_donations((prev) => [...prev, ...message.donations])
            set_page((prev) => prev + 1)
          }
          set_has_more(message.error ? false : message.has_more)
          set_is_fetching_next(false)
        }
      }
    }

    window.addEventListener('message', handle_message)
    return () => window.removeEventListener('message', handle_message)
  }, [])

  useEffect(() => {
    if (!viewing_donations) {
      set_donations([])
      set_page(1)
      set_has_more(true)
      set_is_fetching_next(false)
      return
    }

    set_is_fetching(true)
    post_message(vscode, {
      command: 'GET_DONATIONS',
      page: 1
    })
  }, [viewing_donations, vscode])

  const on_fetch_next_page = useCallback(() => {
    if (is_fetching_next || !has_more || is_fetching || page === 1) {
      return
    }
    set_is_fetching_next(true)
    post_message(vscode, {
      command: 'GET_DONATIONS',
      page
    })
  }, [is_fetching_next, has_more, page, is_fetching, vscode])

  return {
    viewing_donations,
    set_viewing_donations,
    donations,
    is_fetching,
    on_fetch_next_page,
    has_more
  }
}
