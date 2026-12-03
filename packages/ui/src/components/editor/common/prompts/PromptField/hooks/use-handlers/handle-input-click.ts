import { HandlerContext } from './types'
import { handle_symbol_click } from '../../../shared/symbols'

export const create_handle_input_click = ({
  props,
  params,
  refs,
  state,
  utils
}: HandlerContext) => {
  const handle_clear = () => {
    refs.has_modified_current_entry_ref.current = false
    utils.update_value('')
    state.set_history_index(-1)
  }

  return (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    const icon_element = target.closest('[data-role="symbol-icon"]')
    const text_element = target.closest('[data-role="symbol-text"]')
    const tab_item = target.closest('[data-role="tab-item"]')
    const tab_new = target.closest('[data-role="tab-new"]')
    const tab_close = target.closest('[data-role="tab-close"]')

    if (icon_element) {
      e.preventDefault()
      e.stopPropagation()
      const symbol_element = (icon_element as HTMLElement).closest<HTMLElement>(
        '[data-type]'
      )
      if (symbol_element) {
        utils.handle_symbol_deletion_by_click(symbol_element)
      }
    } else if (text_element) {
      if (handle_symbol_click(text_element, props)) {
        e.preventDefault()
        e.stopPropagation()

        if (params.input_ref.current) {
          params.input_ref.current.focus()
        }
      }
    } else if (tab_item) {
      e.preventDefault()
      e.stopPropagation()
      const index = parseInt((tab_item as HTMLElement).dataset.index || '0')
      if (index !== props.active_tab_index) {
        props.on_tab_change?.(index)
      } else {
        if (params.input_ref.current) {
          params.input_ref.current.focus()
        }
      }
    } else if (tab_close) {
      e.preventDefault()
      e.stopPropagation()
      if (props.value) {
        handle_clear()
      } else if (props.tabs_count > 1) {
        props.on_tab_delete(props.active_tab_index)
      }
      if (params.input_ref.current) {
        params.input_ref.current.focus()
      }
    } else if (tab_new) {
      e.preventDefault()
      e.stopPropagation()
      props.on_new_tab?.()
    }
  }
}
