type ChatInitializedMessage = {
  action: 'chat-initialized'
}

type ApplyResponseMessage = {
  action: 'apply-response'
  client_id: string
  instructions?: string
  web_configuration_details?: {
    name?: string
    chatbot: string
    model?: string
    reasoning_effort?: string
  }
}

export type Message = ChatInitializedMessage | ApplyResponseMessage
