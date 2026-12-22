import * as vscode from 'vscode'
import { SavePromptPastedTextMessage } from '../../types/messages'
import { PromptViewProvider } from '../prompt-view-provider'
import { PersistentPromptStorage } from '../utils/persistent-prompt-storage'
import { get_markdown_backticks } from '@/utils/get-markdown-backticks'

export const handle_save_prompt_pasted_text = async (
  prompt_view_provider: PromptViewProvider,
  message: SavePromptPastedTextMessage
) => {
  try {
    const storage = new PersistentPromptStorage(
      prompt_view_provider.extension_context,
      'text'
    )
    const id = await storage.save(message.text)

    const backticks = get_markdown_backticks(message.text)
    const block = `${backticks}\n${message.text}\n${backticks}`
    const token_count = Math.ceil(block.length / 4)
    prompt_view_provider.add_text_at_cursor_position(
      `#PastedText(${id}:${token_count})`
    )
  } catch (error) {
    vscode.window.showErrorMessage(`Failed to save pasted text: ${error}`)
  }
}
