import { PromptViewProvider } from '../prompt-view-provider'
import { LAST_REVIEWED_CHANGES_STATE_KEY } from '@/constants/state-keys'
import { OriginalFileState } from '@/features/apply-response/types/original-file-state'

export const handle_request_can_undo = (
  prompt_view_provider: PromptViewProvider
) => {
  const original_states =
    prompt_view_provider.extension_context.workspaceState.get<
      OriginalFileState[]
    >(LAST_REVIEWED_CHANGES_STATE_KEY)
  const can_undo = !!original_states && original_states.length > 0

  prompt_view_provider.send_message({
    command: 'CAN_UNDO_CHANGED',
    can_undo
  })
}
