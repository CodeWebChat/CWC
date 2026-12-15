export let session_state: {
  client_id: string
  instructions?: string
  bind_copy?: boolean
  web_configuration_details?: {
    name?: string
    chatbot: string
    model?: string
    reasoning_effort?: string
  }
} | null = null

export const set_session_state = (state: typeof session_state) => {
  session_state = state
}
