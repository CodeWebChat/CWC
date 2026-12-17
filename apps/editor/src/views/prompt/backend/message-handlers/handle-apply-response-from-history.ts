import { ApplyResponseFromHistoryMessage } from '@/views/prompt/types/messages'
import { apply_response } from '@/features/apply-response/apply-response'

export const handle_apply_response_from_history = async (
  message: ApplyResponseFromHistoryMessage
): Promise<void> => {
  await apply_response({
    response: message.response,
    instructions: message.instructions,
    code_review_description: message.code_review_description,
    files_with_content: message.files,
    created_at: message.created_at,
    api_configuration_details: message.api_configuration_details,
    cli_configuration_details: message.cli_configuration_details,
    web_configuration_details: message.web_configuration_details,
    is_from_agentic_cli: message.is_from_agentic_cli,
    is_from_code_review_command: message.is_from_code_review_command,
    tab_id: message.tab_id
  })
}
