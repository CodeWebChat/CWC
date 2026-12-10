import * as vscode from 'vscode'
import * as state_keys from '@/constants/state-keys'
import { fetch_update_info } from '@/utils/fetch-update-info'
import { update_extension } from '@/utils/update-extension'
import { PromptViewProvider } from '../prompt-view-provider'

export const handle_update_extension = async (
  prompt_view_provider: PromptViewProvider
) => {
  if (prompt_view_provider.is_updating) {
    return
  }

  const current_version =
    prompt_view_provider.extension_context.extension.packageJSON.version
  if (!current_version) {
    return
  }

  prompt_view_provider.is_updating = true
  prompt_view_provider.send_message({
    command: 'UPDATE_INFO',
    update_info: {
      ...prompt_view_provider.update_info,
      is_updating: true
    }
  })

  try {
    const config = vscode.workspace.getConfiguration('codeWebChat')
    const default_minimum_release_age =
      config.inspect<number>('minimumReleaseAge')!.defaultValue!
    const minimum_release_age =
      config.get<number>('minimumReleaseAge') ?? default_minimum_release_age

    const update_info = await fetch_update_info(
      current_version,
      minimum_release_age
    )

    prompt_view_provider.update_info = update_info
    prompt_view_provider.extension_context.globalState.update(
      state_keys.LAST_UPDATE_CHECK_TIMESTAMP_STATE_KEY,
      Date.now()
    )
    prompt_view_provider.extension_context.globalState.update(
      state_keys.CACHED_UPDATE_INFO_STATE_KEY,
      update_info
    )

    if (update_info.is_available && update_info.latest_version_tag) {
      prompt_view_provider.send_message({
        command: 'UPDATE_INFO',
        update_info: {
          ...update_info,
          is_updating: true
        }
      })
      update_extension({
        tag_name: update_info.latest_version_tag,
        extension_context: prompt_view_provider.extension_context
      })
    } else {
      prompt_view_provider.is_updating = false
      prompt_view_provider.send_message({
        command: 'UPDATE_INFO',
        update_info: {
          ...update_info,
          is_updating: false
        }
      })
    }
  } catch (error) {
    prompt_view_provider.is_updating = false
    prompt_view_provider.send_message({
      command: 'UPDATE_INFO',
      update_info: {
        ...prompt_view_provider.update_info,
        is_updating: false
      }
    })
    throw error
  }
}
