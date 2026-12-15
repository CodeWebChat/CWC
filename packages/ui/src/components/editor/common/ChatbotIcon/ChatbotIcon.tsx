import { CHATBOTS } from '@shared/constants/chatbots'
import { Icon } from '../Icon'

const chatbot_to_icon: Record<keyof typeof CHATBOTS, Icon.Variant> = {
  'AI Studio': 'AI_STUDIO',
  ChatGPT: 'CHATGPT',
  Claude: 'CLAUDE',
  Copilot: 'COPILOT',
  DeepSeek: 'DEEPSEEK',
  Doubao: 'DOUBAO',
  Gemini: 'GEMINI',
  'GitHub Copilot': 'GITHUB_COPILOT',
  Grok: 'GROK',
  HuggingChat: 'HUGGING_CHAT',
  'Kimi (China)': 'KIMI',
  'Kimi (Global)': 'KIMI',
  Mistral: 'MISTRAL',
  'Meta AI': 'META',
  Arena: 'ARENA',
  Qwen: 'QWEN',
  Together: 'TOGETHER',
  Yuanbao: 'YUANBAO',
  'Z (China)': 'Z_AI',
  'Z (Global)': 'Z_AI'
}

export namespace ChatbotIcon {
  export type Props = {
    chatbot?: keyof typeof CHATBOTS
  }
}

export const ChatbotIcon: React.FC<ChatbotIcon.Props> = ({ chatbot }) => {
  if (!chatbot) return null

  const variant = chatbot_to_icon[chatbot]
  if (!variant) return null

  return <Icon variant={variant} />
}
