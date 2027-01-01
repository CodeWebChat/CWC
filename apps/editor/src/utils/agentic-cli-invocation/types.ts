export type StreamParser = {
  parse_stream_line?: (
    parsed: any,
    report_progress: (msg: string) => void
  ) => { output?: string } | undefined
  parse_final_output?: (
    parsed: any,
    current_output: string
  ) => string | undefined
}

export type CodingAgent = StreamParser & {
  id: string
  label: string
  cmd: string
  is_installed: () => boolean
  get_documentation_url: () => string
  get_headless_args: (params: { cwd: string }) => string[]
  get_integrated_terminal_edit_args?: (params: { cwd: string }) => string[]
  get_integrated_terminal_ask_args?: (params: { cwd: string }) => string[]
  get_post_integrated_terminal_args?: (params: {
    cli_prompt_type?: 'edit' | 'ask'
  }) => string[]
  get_run_in_terminal_args?: (params: { custom_args: string[] }) => string[]
  get_prompt_file_args?: (temp_prompt_path: string) => string[]
  get_integrated_terminal_prompt_args?: (temp_prompt_path: string) => string
  create_stream_parser?: () => StreamParser
}
