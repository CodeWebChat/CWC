import { CodingAgent, StreamParser } from '../types'
import { check_command_exists } from '../utils/check-command-exists'
import { get_progress_dots } from '../utils/get-progress-dots'
import { AGENTS } from '../../../constants/agents'

const create_stream_parser = (): StreamParser => {
  let last_action_name = ''
  let action_count = 0
  let accumulated_output = ''

  const report_action_progress = (
    raw_name: string,
    report_progress: (msg: string) => void
  ) => {
    const action_name = raw_name.replace(/_/g, ' ').toLowerCase()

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
    if (parsed.type === 'tool_call' && parsed.tool) {
      report_action_progress(parsed.tool, report_progress)
    } else if (parsed.type === 'step_update' && parsed.step) {
      report_action_progress(parsed.step, report_progress)
    } else if (parsed.method === 'session/update') {
      const update = parsed.params?.update
      if (update?.sessionUpdate === 'tool_call' && update.toolName) {
        report_action_progress(update.toolName, report_progress)
      } else if (
        update?.sessionUpdate === 'agent_message_chunk' &&
        update.content?.text
      ) {
        accumulated_output += update.content.text
        return { output: accumulated_output }
      }
    } else if (parsed.type === 'message_chunk' && parsed.text) {
      accumulated_output += parsed.text
      return { output: accumulated_output }
    } else if (parsed.type === 'message' && parsed.text) {
      accumulated_output += parsed.text
      return { output: accumulated_output }
    }

    if (parsed.type === 'result' && parsed.result) {
      last_action_name = ''
      action_count = 0
      return {
        output:
          typeof parsed.result === 'string'
            ? parsed.result
            : parsed.result.text || parsed.result.response || ''
      }
    } else if (parsed.text && typeof parsed.text === 'string' && !parsed.type) {
      accumulated_output += parsed.text
      return { output: accumulated_output }
    }
  }

  const parse_final_output: NonNullable<StreamParser['parse_final_output']> = (
    parsed,
    current_output
  ) => {
    // The last line may lack a newline and still be a chunk to append
    const result = parse_stream_line(parsed, () => {})
    if (result?.output !== undefined) {
      return result.output
    }

    if (parsed.response) {
      return parsed.response
    } else if (parsed.output) {
      return typeof parsed.output === 'string'
        ? parsed.output
        : parsed.output.text || ''
    }
    return current_output || parsed.text || ''
  }

  return { parse_stream_line, parse_final_output }
}

const agent_name = 'Grok Build'

export const grok_agent: CodingAgent = {
  id: 'grok',
  label: agent_name,
  cmd: 'grok',
  is_installed: () => check_command_exists('grok'),
  get_documentation_url: () => AGENTS[agent_name].docs_url,
  get_prompt_file_args: (temp_prompt_path) => [
    '--prompt-file',
    temp_prompt_path
  ],
  get_headless_args: () => ['--yolo', '--output-format', 'streaming-json'],
  // get_post_integrated_terminal_args: () => ['continue'], // Broken on their end
  create_stream_parser
}
