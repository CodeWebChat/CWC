import { useState, useEffect } from 'react'
import { BackendMessage } from '../../types/messages'
import { post_message } from '../utils/post-message'
import {
  ApiConfigurationDetails,
  CliConfigurationDetails,
  WebConfigurationDetails
} from '@shared/types/stashed-changes-item'
import { ItemInChangesReview } from '@shared/types/file-in-changes-review'
import { simplify_prompt_symbols } from '@shared/utils/simplify-prompt-symbols'

export const use_changes_review_manager = (vscode: any) => {
  const [items_in_changes_review, set_items_in_changes_review] =
    useState<ItemInChangesReview[]>()
  const [instructions, set_instructions] = useState<string>()
  const [overridden_instructions, set_overridden_instructions] =
    useState<string>()
  const [changes_review_item_created_at, set_changes_review_item_created_at] =
    useState<number>()
  const [api_configuration_details, set_api_configuration_details] =
    useState<ApiConfigurationDetails>()
  const [cli_configuration_details, set_cli_configuration_details] =
    useState<CliConfigurationDetails>()
  const [web_configuration_details, set_web_configuration_details] =
    useState<WebConfigurationDetails>()
  const [is_from_agentic_cli, set_is_from_agentic_cli] =
    useState<boolean>(false)
  const [is_from_review_changes_command, set_is_from_review_changes_command] =
    useState<boolean>(false)
  const [is_keep_focused, set_is_keep_focused] = useState<boolean>(false)

  const has_changes_to_review = !!items_in_changes_review?.some(
    (f) => f.type === 'file'
  )
  const is_keep_disabled =
    !items_in_changes_review ||
    items_in_changes_review.filter((f) => f.type === 'file' && f.is_checked)
      .length === 0 ||
    items_in_changes_review.some((f) => f.type === 'file' && f.is_applying)

  useEffect(() => {
    if (is_keep_disabled || !has_changes_to_review) {
      set_is_keep_focused(false)
      return
    }

    const timeout = setTimeout(() => {
      set_is_keep_focused(true)
    }, 500)
    return () => clearTimeout(timeout)
  }, [is_keep_disabled, has_changes_to_review])

  const handle_discard_user_changes_in_changes_review = (file: {
    file_path: string
    workspace_name?: string
  }) => {
    post_message(vscode, {
      command: 'DISCARD_USER_CHANGES_IN_CHANGES_REVIEW',
      file_path: file.file_path,
      workspace_name: file.workspace_name
    })
  }

  const handle_edit_overridden_instructions = (value: string) => {
    const trimmed = value.trim()
    const simplified_original = instructions
      ? simplify_prompt_symbols({ prompt: instructions })
      : undefined
    const is_identical_to_original =
      instructions !== undefined &&
      (trimmed === instructions.trim() || trimmed === simplified_original)
    const next_overridden_instructions =
      !is_identical_to_original &&
      (trimmed.length > 0 || Boolean(simplified_original))
        ? trimmed
        : undefined

    set_overridden_instructions(next_overridden_instructions)
    post_message(vscode, {
      command: 'EDIT_OVERRIDDEN_INSTRUCTIONS',
      value,
      original_instructions: instructions,
      created_at: changes_review_item_created_at
    })
  }

  useEffect(() => {
    const handle_message = (event: MessageEvent<BackendMessage>) => {
      const message = event.data
      if (message.command === 'CHANGES_REVIEW_STARTED') {
        set_items_in_changes_review(message.items)
        set_instructions(message.instructions)
        set_overridden_instructions(message.overridden_instructions)
        set_changes_review_item_created_at(message.created_at)
        set_api_configuration_details(message.api_configuration_details)
        set_cli_configuration_details(message.cli_configuration_details)
        set_web_configuration_details(message.web_configuration_details)
        set_is_from_agentic_cli(message.is_from_agentic_cli ?? false)
        set_is_from_review_changes_command(
          message.is_from_review_changes_command ?? false
        )
      } else if (message.command === 'UPDATE_FILE_IN_CHANGES_REVIEW') {
        set_items_in_changes_review((current_items) => {
          const items = current_items ?? []
          const existing_file_index = items.findIndex(
            (f) =>
              f.type === 'file' &&
              f.file_path === message.file.file_path &&
              f.workspace_name === message.file.workspace_name
          )

          if (existing_file_index !== -1) {
            const new_items = [...items]
            const existing_item = items[existing_file_index]
            if (existing_item.type === 'file') {
              new_items[existing_file_index] = {
                ...message.file,
                is_checked: existing_item.is_checked,
                is_applying: existing_item.is_applying,
                apply_status: existing_item.apply_status,
                apply_progress: existing_item.apply_progress,
                apply_tokens_per_second: existing_item.apply_tokens_per_second
              }
            }
            return new_items
          } else {
            return [...items, { ...message.file, is_checked: true }]
          }
        })
      } else if (message.command === 'REMOVE_FILE_FROM_CHANGES_REVIEW') {
        set_items_in_changes_review((current_items) => {
          if (!current_items) return undefined
          return current_items.filter(
            (item) =>
              !(
                item.type === 'file' &&
                item.file_path === message.file_path &&
                item.workspace_name === message.workspace_name
              )
          )
        })
      } else if (message.command === 'UPDATE_FILE_PROGRESS') {
        set_items_in_changes_review((current_items) => {
          if (!current_items) return undefined
          const items = current_items ?? []
          const existing_file_index = items.findIndex(
            (f) =>
              f.type === 'file' &&
              f.file_path === message.file_path &&
              f.workspace_name === message.workspace_name
          )

          if (existing_file_index !== -1) {
            const new_items = [...items]
            const existing_item = items[existing_file_index]
            if (existing_item.type === 'file') {
              new_items[existing_file_index] = {
                ...existing_item,
                is_applying: message.is_applying,
                apply_status: message.apply_status,
                apply_progress: message.apply_progress,
                apply_tokens_per_second: message.apply_tokens_per_second,
                is_applied_with_patch_repair:
                  message.apply_status === 'done'
                    ? true
                    : existing_item.is_applied_with_patch_repair
              }
            }
            return new_items
          }
          return items
        })
      } else if (message.command === 'OVERRIDDEN_INSTRUCTIONS_UPDATED') {
        set_overridden_instructions(message.overridden_instructions)
      } else if (message.command === 'CHANGES_REVIEW_FINISHED') {
        set_items_in_changes_review(undefined)
        set_instructions(undefined)
        set_overridden_instructions(undefined)
        set_changes_review_item_created_at(undefined)
        set_api_configuration_details(undefined)
        set_cli_configuration_details(undefined)
        set_web_configuration_details(undefined)
        set_is_from_agentic_cli(false)
        set_is_from_review_changes_command(false)
      }
    }

    window.addEventListener('message', handle_message)
    return () => window.removeEventListener('message', handle_message)
  }, [])

  return {
    items_in_changes_review,
    set_items_in_changes_review,
    instructions,
    overridden_instructions,
    changes_review_item_created_at,
    handle_discard_user_changes_in_changes_review,
    handle_edit_overridden_instructions,
    api_configuration_details,
    cli_configuration_details,
    web_configuration_details,
    is_from_agentic_cli,
    is_from_review_changes_command,
    has_changes_to_review,
    is_keep_disabled,
    is_keep_focused
  }
}
