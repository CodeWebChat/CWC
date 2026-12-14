import { useState } from 'react'
import { ChangesReview } from './ChangesReview'

export default {
  component: ChangesReview
}

const base_files = [
  {
    type: 'file',
    file_path: 'src/components/Button/Button.tsx',
    lines_added: 10,
    lines_removed: 2,
    ai_content: 'export const Button = () => <button>Click me</button>'
  },
  {
    type: 'file',
    file_path: 'src/components/Input/Input.module.scss',
    lines_added: 5,
    lines_removed: 5
  },
  {
    type: 'file',
    file_path: 'src/utils/helpers.ts',
    lines_added: 20,
    lines_removed: 0
  }
]

const files_using_fallbacks = [
  {
    type: 'file',
    file_path: 'src/new-feature.ts',
    file_state: 'new',
    lines_added: 50,
    lines_removed: 0
  },
  {
    type: 'file',
    file_path: 'src/old-component.tsx',
    file_state: 'deleted',
    lines_added: 0,
    lines_removed: 100,
    ai_content: ''
  },
  {
    type: 'file',
    file_path: 'src/complex-logic.js',
    diff_application_method: 'recount',
    lines_added: 15,
    lines_removed: 12
  },
  {
    type: 'file',
    file_path: 'src/aggressive-fallback.css',
    diff_application_method: 'search_and_replace',
    lines_added: 8,
    lines_removed: 3
  }
]

const log_action =
  (action: string) =>
  (...args: any[]) => {
    console.log(action, ...args)
  }

const InteractiveChangesReview = (props: any) => {
  const [items, set_items] = useState(
    props.items.map((f: any) =>
      f.type === 'file' ? { ...f, is_checked: true } : f
    )
  )
  const [overridden_instructions, set_overridden_instructions] = useState<
    string | undefined
  >(props.overridden_instructions)

  const handle_toggle_file = ({
    file_path,
    workspace_name,
    is_checked
  }: {
    file_path: string
    workspace_name?: string
    is_checked: boolean
  }) => {
    set_items(
      items.map((f: any) =>
        f.type === 'file' &&
        f.file_path === file_path &&
        f.workspace_name === workspace_name
          ? { ...f, is_checked }
          : f
      )
    )
    log_action('on_toggle_file')({ file_path, workspace_name, is_checked })
  }

  return (
    <ChangesReview
      {...props}
      items={items}
      overridden_instructions={overridden_instructions}
      created_at={props.created_at ?? Date.now() - 1000 * 60 * 3}
      translations={{
        failed_to_apply_changes_to_file: 'Failed to apply changes to file',
        files_failed_to_apply_changes:
          '{error_count} of {total_count} files failed to apply changes',
        files_applied_with_fallback:
          '{count} of {total_count} files applied with fallback',
        fix: 'Fix',
        fix_all: 'Fix all',
        no_changes_to_review_yet: 'No changes to review yet...',
        edit: 'Edit',
        describe_changes: 'Describe changes',
        describe_changes_placeholder: 'Changes description',
        restore_original: 'Restore original',
        cancel: 'Cancel',
        save: 'Save',
        ...props.translations
      }}
      on_edit_overridden_instructions={(value) => {
        const trimmed = value.trim()
        const is_identical =
          props.instructions !== undefined &&
          trimmed === props.instructions.trim()
        set_overridden_instructions(
          !is_identical &&
            (trimmed.length > 0 || Boolean(props.instructions?.trim()))
            ? trimmed
            : undefined
        )
        log_action('on_edit_overridden_instructions')(value)
      }}
      on_toggle_file={handle_toggle_file}
      on_focus_file={log_action('on_focus_file')}
      on_go_to_file={log_action('on_go_to_file')}
      on_patch_repair={log_action('on_patch_repair')}
      on_discard_user_changes={log_action('on_discard_user_changes')}
      on_preview_generated_code={log_action('on_preview_generated_code')}
      on_fix_all_failed={log_action('on_fix_all_failed')}
    />
  )
}

export const Default = () => <InteractiveChangesReview items={base_files} />

export const WithoutFiles = () => <InteractiveChangesReview items={[]} />

export const WithSingleFile = () => (
  <InteractiveChangesReview items={[base_files[0]]} />
)

export const WithFallbacks = () => (
  <InteractiveChangesReview items={[...base_files, ...files_using_fallbacks]} />
)

export const WithMultipleWorkspaces = () => (
  <InteractiveChangesReview
    items={[
      {
        ...base_files[0],
        workspace_name: 'project-a'
      },
      {
        ...base_files[1],
        workspace_name: 'project-b'
      },
      {
        ...base_files[2],
        workspace_name: 'project-a'
      }
    ]}
    has_multiple_workspaces={true}
  />
)

export const WithText = () => (
  <InteractiveChangesReview
    items={[
      { type: 'text', content: 'This is a text item.' },
      ...base_files,
      {
        type: 'text',
        content:
          'Another text item explaining something with **markdown**.\n\n*   List item 1\n*   List item 2\n\n`some code here`'
      },
      {
        type: 'file',
        file_path: 'src/components/ErrorComponent.tsx',
        is_apply_failed: true,
        lines_added: 5,
        lines_removed: 2,
        ai_content: 'export const ErrorComponent = () => <div>Error</div>'
      },
      ...files_using_fallbacks
    ]}
  />
)

export const WithShortInstructions = () => (
  <InteractiveChangesReview
    items={base_files}
    instructions="This is a short instruction."
  />
)

export const WithMediumInstructions = () => (
  <InteractiveChangesReview
    items={base_files}
    instructions="This is a medium length instruction, it should have the default font size and it's here to demonstrate the behavior."
  />
)

export const WithLongInstructions = () => (
  <InteractiveChangesReview
    items={base_files}
    instructions="This is a very long instruction, it is designed to be very long to test the small font size. It should wrap and clamp to three lines. We need to make sure this text is long enough to trigger the smaller font size. This should be more than 160 characters for sure."
  />
)
