import axios from 'axios'
import { PromptViewProvider } from '../prompt-view-provider'
import { GetDonationsMessage, Donation } from '../../types/messages'
import { Logger } from '@shared/utils/logger'

export const handle_get_donations = async (
  provider: PromptViewProvider,
  message: GetDonationsMessage
) => {
  const page = message.page ?? 1
  try {
    const response = await axios.get(
      `https://app.buymeacoffee.com/api/v1/timeline/project/2889789/?page=${page}&per_page=10`
    )

    if (response.data?.data) {
      const donations: Donation[] = response.data.data.map((raw: any) => ({
        supporter_name: raw.supporter?.name,
        support_message: raw.support_message,
        support_note:
          raw.message_visibility !== false
            ? (raw.supporter_message?.note ?? '')
            : ''
      }))

      provider.send_message({
        command: 'DONATIONS',
        donations,
        page,
        has_more: Boolean(response.data.links?.next)
      })
    } else {
      provider.send_message({
        command: 'DONATIONS',
        donations: [],
        page,
        has_more: false
      })
    }
  } catch (error) {
    Logger.error({
      function_name: 'handle_get_donations',
      message: 'Failed to fetch donations',
      data: { error, page }
    })
    provider.send_message({
      command: 'DONATIONS',
      donations: [],
      page,
      has_more: false,
      error: true
    })
  }
}
