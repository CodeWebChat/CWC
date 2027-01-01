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
    flags_placeholder: '--model claude-sonnet-5-6 --effort medium',
    example_flags: [
      '--model claude-fable-5-2 --effort max',
      '--model claude-fable-5-2 --effort xhigh',
      '--model claude-fable-5-2 --effort high',
      '--model claude-fable-5-2 --effort medium',
      '--model claude-fable-5-2 --effort low',

      '--model claude-opus-5-6 --effort max',
      '--model claude-opus-5-6 --effort xhigh',
      '--model claude-opus-5-6 --effort high',
      '--model claude-opus-5-6 --effort medium',
      '--model claude-opus-5-6 --effort low',

      '--model claude-sonnet-5-6 --effort max',
      '--model claude-sonnet-5-6 --effort xhigh',
      '--model claude-sonnet-5-6 --effort high',
      '--model claude-sonnet-5-6 --effort medium',
      '--model claude-sonnet-5-6 --effort low',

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
    flags_placeholder: '--model gpt-6.2-sol -c model_reasoning_effort=medium',
    example_flags: [
      '--model gpt-6.3-astra -c model_reasoning_effort=persistent',
      '--model gpt-6.3-astra -c model_reasoning_effort=ultra',
      '--model gpt-6.3-astra -c model_reasoning_effort=max',
      '--model gpt-6.3-astra -c model_reasoning_effort=xhigh',
      '--model gpt-6.3-astra -c model_reasoning_effort=high',
      '--model gpt-6.3-astra -c model_reasoning_effort=medium',
      '--model gpt-6.3-astra -c model_reasoning_effort=low',

      '--model gpt-6.2-sol -c model_reasoning_effort=ultra',
      '--model gpt-6.2-sol -c model_reasoning_effort=max',
      '--model gpt-6.2-sol -c model_reasoning_effort=xhigh',
      '--model gpt-6.2-sol -c model_reasoning_effort=high',
      '--model gpt-6.2-sol -c model_reasoning_effort=medium',
      '--model gpt-6.2-sol -c model_reasoning_effort=low',

      '--model gpt-6.1-terra -c model_reasoning_effort=ultra',
      '--model gpt-6.1-terra -c model_reasoning_effort=max',
      '--model gpt-6.1-terra -c model_reasoning_effort=xhigh',
      '--model gpt-6.1-terra -c model_reasoning_effort=high',
      '--model gpt-6.1-terra -c model_reasoning_effort=medium',
      '--model gpt-6.1-terra -c model_reasoning_effort=low',

      '--model gpt-6-luna -c model_reasoning_effort=max',
      '--model gpt-6-luna -c model_reasoning_effort=xhigh',
      '--model gpt-6-luna -c model_reasoning_effort=high',
      '--model gpt-6-luna -c model_reasoning_effort=medium',
      '--model gpt-6-luna -c model_reasoning_effort=low'
    ]
  },
  Devin: {
    docs_url: 'https://docs.devin.ai/cli/reference/commands',
    homepage_url: 'https://docs.devin.ai/work-with-devin/devin-cli',
    flags_placeholder: '--model claude-opus-5-5-high',
    example_flags: [
      '--model claude-opus-5-5-high',
      '--model claude-sonnet-5-5-high',
      '--model gpt-6-astra-high',
      '--model gpt-6-sol-high',
      '--model swe-2-high'
    ]
  },
  'GitHub Copilot': {
    docs_url:
      'https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-command-reference',
    homepage_url: 'https://github.com/features/copilot',
    flags_placeholder: '--model claude-sonnet-5.5 --effort high',
    example_flags: [
      '--model gpt-6-sol --effort high',
      '--model gpt-6-luna --effort high',
      '--model gpt-6-astra --effort high',
      '--model gpt-5.6-sol --effort high',
      '--model gpt-5.6-terra --effort high',
      '--model gpt-5.6-luna --effort high',
      '--model gpt-5.3-codex --effort high',

      '--model claude-sonnet-5.5 --effort high',
      '--model claude-sonnet-5 --effort high',
      '--model claude-fable-5.2 --effort high',
      '--model claude-fable-5.1 --effort high',
      '--model claude-fable-5 --effort high',
      '--model claude-opus-5.5 --effort high',
      '--model claude-opus-5 --effort high',
      '--model claude-opus-4.8 --effort high',
      '--model claude-opus-4.8-fast --effort high',
      '--model claude-sonnet-4.6 --effort high',
      '--model claude-haiku-5.5 --effort high',
      '--model claude-haiku-4.5 --effort high',

      '--model mai-code-1.1-flash --effort high',

      '--model gemini-4-carbon --effort high',
      '--model gemini-4-argon --effort high',
      '--model gemini-3.8-flash --effort high',

      '--model grok-4.7 --effort high',
      '--model grok-4.6 --effort high',

      '--model kimi-k3 --effort high'
    ]
  },
  'Grok Build': {
    docs_url: 'https://docs.x.ai/build/cli/headless-scripting',
    homepage_url: 'https://x.ai/build',
    flags_placeholder: '--model grok-4.7 --effort medium',
    example_flags: [
      '--model grok-4.7 --effort xhigh',
      '--model grok-4.7 --effort high',
      '--model grok-4.7 --effort medium',
      '--model grok-4.7 --effort low'
    ]
  },
  OpenCode: {
    docs_url: 'https://opencode.ai/v2/docs',
    homepage_url: 'https://opencode.ai/',
    flags_placeholder: '-m opencode-go/deepseek-v4.1-flash#high',
    example_flags: [
      '-m opencode-go/deepseek-v4.1-flash#high',
      '-m opencode-go/deepseek-v4-pro#high',
      '-m opencode-go/glm-5.3#high',
      '-m opencode-go/grok-4.7#high',
      '-m opencode-go/glm-5.3-flash#high',
      '-m opencode-go/gpt-5.6-luna#high',
      '-m opencode-go/gpt-6-luna#high',
      '-m opencode-go/claude-haiku-5-5#high',
      '-m opencode-go/kimi-k3',
      '-m opencode-go/mimo-v2.6-flash',
      '-m opencode-go/mimo-v2.6-pro',
      '-m opencode-go/minimax-m3',
      '-m opencode-go/minimax-m3.1-flash#high',
      '-m opencode-go/qwen3.8-max',
      '-m opencode-go/qwen3.8-flash',
      '-m opencode-go/qwen3.7-plus',
      '-m opencode-go/kimi-k3.1-pro#high',
      '-m opencode-go/iceman-contributor-free',
      '-m opencode-go/gemini-4-argon#high',
      '-m opencode-go/hy4#high',
      '-m opencode-go/qwen4-max#high',
      '-m opencode-go/longcat-2.5',
      '-m opencode-go/step-5#high',
      '-m opencode-go/hy4-flash#high',
      '-m opencode-go/beam-contributor#high',
      '-m opencode-go/glm-5.4#high',
      '-m opencode-go/minimax-m4#high',
      '-m opencode-go/muse-ember-1.1#high',
      '-m opencode-go/deepseek-v4.1-flash-fast#high',
      '-m opencode-go/kimi-k3.2-flash#high',
      '-m opencode-go/subq-savant-1.4#high',
      '-m opencode-go/subq-savant-1.5#high'
    ]
  }
} satisfies Agents
