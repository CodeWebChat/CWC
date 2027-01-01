import { CodingAgent, StreamParser } from '../types'
import { check_command_exists } from '../utils/check-command-exists'
import { get_progress_dots } from '../utils/get-progress-dots'
import { AGENTS } from '../../../constants/agents'

const create_stream_parser = (): StreamParser => {
  let last_action_name = ''
  let action_count = 0
  const reported_tool_ids = new Set<string>()

  const report_tool_progress = (
    tool: { id?: string; name: string },
    report_progress: (msg: string) => void
  ) => {
    if (tool.id) {
      if (reported_tool_ids.has(tool.id)) return
      reported_tool_ids.add(tool.id)
    }

    const action_name = tool.name.replace(/_/g, ' ').toLowerCase()

    if (action_name === last_action_name) {
      action_count++
    } else {
      last_action_name = action_name
      action_count = 1
    }

    report_progress(`${action_name}${get_progress_dots(action_count)}`)
  }

  const parse_stream_line: NonNullable<StreamParser['parse_stream_line']> = (
    parsed,
    report_progress
  ) => {
    if (parsed.type === 'stream_event' && parsed.event) {
      if (
        parsed.event.type === 'content_block_start' &&
        parsed.event.content_block?.type === 'tool_use'
      ) {
        const tool = parsed.event.content_block
        if (tool.name) {
          report_tool_progress(tool, report_progress)
        }
      }
    } else if (parsed.type === 'assistant' && parsed.message?.content) {
      const content = Array.isArray(parsed.message.content)
        ? parsed.message.content
        : []

      for (const block of content) {
        if (block?.type === 'tool_use' && block.name) {
          report_tool_progress(block, report_progress)
        }
      }
    } else if (parsed.result) {
      return {
        output:
          typeof parsed.result === 'string'
            ? parsed.result
            : parsed.result.text || ''
      }
    }
  }

  const parse_final_output: NonNullable<StreamParser['parse_final_output']> = (
    parsed,
    current_output
  ) => {
    if (parsed.result) {
      return typeof parsed.result === 'string'
        ? parsed.result
        : parsed.result.text || ''
    }
    return current_output
  }

  return { parse_stream_line, parse_final_output }
}

const agent_name = 'Claude Code'

export const claude_agent: CodingAgent = {
  id: 'claude',
  label: agent_name,
  cmd: 'claude',
  is_installed: () => check_command_exists('claude'),
  get_documentation_url: () => AGENTS[agent_name].docs_url,
  get_headless_args: () => [
    '--print',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    '--permission-mode',
    'acceptEdits'
  ],
  get_integrated_terminal_edit_args: () => ['--permission-mode', 'acceptEdits'],
  get_integrated_terminal_ask_args: () => ['--permission-mode', 'dontAsk'],
  create_stream_parser
}
