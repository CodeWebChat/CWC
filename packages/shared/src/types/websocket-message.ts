export type Chat = {
  url: string
  model?: string
  reasoning_effort?: string
  system_instructions?: string
  options?: string[]
}

export type InitializeChatMessage = {
  action: 'initialize-chat'
  text: string
  url: string
  client_id: string
  name?: string
  chatbot?: string
  model?: string
  reasoning_effort?: string
  system_instructions?: string
  options?: string[]
  instructions?: string
  inject_apply_response_button?: boolean
}

export type BrowserConnectionStatusMessage = {
  action: 'browser-connection-status'
  has_connected_browser: boolean
}

export type ApplyResponseMessage = {
  action: 'apply-response'
  client_id: string
  instructions?: string
  web_configuration_details?: {
    name?: string
    chatbot: string
    model?: string
    reasoning_effort?: string
  }
  tab_id?: number
}

export type ChangesReviewAcceptedMessage = {
  action: 'changes-review-accepted'
  tab_id: number
}

export type ClientIdAssignmentMessage = {
  action: 'client-id-assignment'
  client_id: string
}

export type PingMessage = {
  action: 'ping'
}

export type PongMessage = {
  action: 'pong'
}

export type ForwardedPortsMessage = {
  action: 'forwarded-ports'
  ports: number[]
}

export type WebSocketMessage =
  | InitializeChatMessage
  | BrowserConnectionStatusMessage
  | ClientIdAssignmentMessage
  | ApplyResponseMessage
  | ChangesReviewAcceptedMessage
  | PingMessage
  | PongMessage
  | ForwardedPortsMessage
