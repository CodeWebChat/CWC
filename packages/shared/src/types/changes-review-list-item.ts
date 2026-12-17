import { FileInChangesReview } from './file-in-changes-review'

export type ApiConfigurationDetails = {
  provider: string
  model: string
  reasoning_effort?: string
}

export type CliConfigurationDetails = {
  name?: string
  agent: string
  flags?: string
}

export type WebConfigurationDetails = {
  name?: string
  chatbot: string
  model?: string
  reasoning_effort?: string
}

export type ChangesReviewListItem = {
  response: string
  instructions?: string
  changes_description?: string
  created_at: number
  lines_added?: number
  lines_removed?: number
  files?: FileInChangesReview[]
  api_configuration_details?: ApiConfigurationDetails
  cli_configuration_details?: CliConfigurationDetails
  web_configuration_details?: WebConfigurationDetails
  is_not_looked_at?: boolean
  is_from_agentic_cli?: boolean
  is_from_review_changes_command?: boolean
  tab_id?: number
}
