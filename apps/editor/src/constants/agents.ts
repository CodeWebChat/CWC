type Agents = {
  [name: string]: {
    docs_url?: string
    homepage_url?: string
    flags_placeholder: string
    example_flags: string[]
  }
}

export const AGENTS = {
  Antigravity: {
    docs_url: 'https://antigravity.google/docs/cli/headless/',
    homepage_url: 'https://antigravity.google/product/antigravity-cli/',
    flags_placeholder: "--model 'Gemini Hydrogen (Medium)'",
    example_flags: [
      "--model 'Gemini Neon (XHigh)'",
      "--model 'Gemini Neon (High)'",
      "--model 'Gemini Neon (Medium)'",
      "--model 'Gemini Neon (Low)'",

      "--model 'Gemini Carbon (High)'",
      "--model 'Gemini Carbon (Medium)'",
      "--model 'Gemini Carbon (Low)'",

      "--model 'Gemini Helium (XHigh)'",
      "--model 'Gemini Helium (High)'",
      "--model 'Gemini Helium (Medium)'",
      "--model 'Gemini Helium (Low)'",

      "--model 'Gemini Hydrogen (XHigh)'",
      "--model 'Gemini Hydrogen (High)'",
      "--model 'Gemini Hydrogen (Medium)'",
      "--model 'Gemini Hydrogen (Low)'",

      '--model Claude Opus 5.5 (High)',
      '--model Claude Opus 5.5 (Medium)',
      '--model Claude Opus 5.5 (Low)',

      '--model Claude Sonnet 5.5 (High)',
      '--model Claude Sonnet 5.5 (Medium)',
      '--model Claude Sonnet 5.5 (Low)'
    ]
  },
  'Claude Code': {
    docs_url: 'https://code.claude.com/docs/en/headless',
    homepage_url: 'https://code.claude.com/docs/en/quickstart',
    flags_placeholder: '--model claude-sonnet-5-5 --effort medium',
    example_flags: [
      '--model claude-fable-5-1 --effort max',
      '--model claude-fable-5-1 --effort xhigh',
      '--model claude-fable-5-1 --effort high',
      '--model claude-fable-5-1 --effort medium',
      '--model claude-fable-5-1 --effort low',
      '--model claude-opus-5-5 --effort max',
      '--model claude-opus-5-5 --effort xhigh',
      '--model claude-opus-5-5 --effort high',
      '--model claude-opus-5-5 --effort medium',
      '--model claude-opus-5-5 --effort low',
      '--model claude-sonnet-5-5 --effort max',
      '--model claude-sonnet-5-5 --effort xhigh',
      '--model claude-sonnet-5-5 --effort high',
      '--model claude-sonnet-5-5 --effort medium',
      '--model claude-sonnet-5-5 --effort low',
      '--model claude-haiku-5-5 --effort max',
      '--model claude-haiku-5-5 --effort xhigh',
      '--model claude-haiku-5-5 --effort high',
      '--model claude-haiku-5-5 --effort medium',
      '--model claude-haiku-5-5 --effort low'
    ]
  },
  Codex: {
    docs_url: 'https://learn.chatgpt.com/docs/non-interactive-mode',
    homepage_url: 'https://learn.chatgpt.com/docs/codex/cli',
    flags_placeholder: '--model gpt-6.1-sol -c model_reasoning_effort=medium',
    example_flags: [
      '--model gpt-6.1-sol -c model_reasoning_effort=ultra',
      '--model gpt-6.1-sol -c model_reasoning_effort=max',
      '--model gpt-6.1-sol -c model_reasoning_effort=xhigh',
      '--model gpt-6.1-sol -c model_reasoning_effort=high',
      '--model gpt-6.1-sol -c model_reasoning_effort=medium',
      '--model gpt-6.1-sol -c model_reasoning_effort=low',
      '--model gpt-6-luna -c model_reasoning_effort=max',
      '--model gpt-6-luna -c model_reasoning_effort=xhigh',
      '--model gpt-6-luna -c model_reasoning_effort=high',
      '--model gpt-6-luna -c model_reasoning_effort=medium',
      '--model gpt-6-luna -c model_reasoning_effort=low'
    ]
  },
  Cursor: {
    docs_url: 'https://cursor.com/docs/cli/reference/parameters',
    homepage_url: 'https://cursor.com/cli',
    flags_placeholder: '',
    example_flags: []
  },
  Devin: {
    docs_url: 'https://docs.devin.ai/cli/reference/commands',
    homepage_url: 'https://docs.devin.ai/work-with-devin/devin-cli',
    flags_placeholder: '',
    example_flags: []
  },
  'GitHub Copilot': {
    docs_url:
      'https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference',
    homepage_url: 'https://github.com/features/copilot',
    flags_placeholder: '--model claude-sonnet-5.5 --effort medium',
    example_flags: [
      '--model claude-opus-5.5 --effort high',
      '--model claude-sonnet-5.5 --effort medium',
      '--model claude-haiku-5.5 --effort low',
      '--model gpt-6.1-sol --effort high'
    ]
  },
  'Grok Build': {
    docs_url: 'https://docs.x.ai/build/cli/headless-scripting',
    homepage_url: 'https://x.ai/build',
    flags_placeholder: '',
    example_flags: []
  },
  OpenCode: {
    docs_url: 'https://opencode.ai/v2/docs',
    homepage_url: 'https://opencode.ai/',
    flags_placeholder: '-m deepseek/deepseek-flash#high',
    example_flags: [
      '-m deepseek/deepseek-flash#high',
      '-m deepseek/deepseek-flash#low'
    ]
  }
} satisfies Agents
