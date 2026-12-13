import { useState, useEffect, useRef } from 'react'
import styles from './Home.module.scss'
import { Scrollable as UiScrollable } from '@ui/components/editor/common/Scrollable'
import { Tabs as UiTabs } from '@ui/components/editor/prompt-view/Tabs'
import { TargetButton as UiTargetButton } from '@ui/components/editor/prompt-view/TargetButton'
import { TargetButtons as UiTargetButtons } from '@ui/components/editor/prompt-view/TargetButtons'
import { Target } from '@shared/types/target'
import cn from '@shared/utils/classnames'
import { post_message } from '../utils/post-message'
import { BackendMessage } from '@/views/prompt/types/messages'
import { Spacer as UiSpacer } from '@ui/components/editor/prompt-view/Spacer'
import { Translation, use_translation } from '../i18n/use-translation'
import { Tasks as UiTasks } from '@ui/components/editor/prompt-view/Tasks'
import { use_tasks } from './hooks/use-tasks'
import { use_notes } from './hooks/use-notes'
import { use_has_scrolled_past_target_button } from './hooks/use-has-scrolled-past-mode-button'
import { Notes as UiNotes } from '@ui/components/editor/prompt-view/Notes'
import { use_keyboard_shortcuts } from './hooks/use-keyboard-shortcuts'
import {
  ApiPromptType,
  WebPromptType,
  CliPromptType
} from '@shared/types/prompt-types'
import { use_is_landscape } from '../hooks/use-is-landscape'
import { UpdateInfo } from '@/views/prompt/types/messages'
import { UpdateAvailable as UiUpdateAvailable } from '@ui/components/editor/prompt-view/UpdateAvailable'
import { StashedChanges as UiStashedChanges } from '@ui/components/editor/prompt-view/StashedChanges'
import { StashedChangesItem } from '@shared/types/stashed-changes-item'

type Props = {
  vscode: any
  is_active: boolean
  on_web_click: () => void
  on_api_click: () => void
  on_cli_click: () => void
  version: string
  is_setup_complete: boolean
  is_connected: boolean
  on_donate_click: () => void
  web_prompt_type: WebPromptType
  api_prompt_type: ApiPromptType
  cli_prompt_type: CliPromptType
  update_info: UpdateInfo
  targets_order: Target[]
  on_targets_reorder: (new_order: Target[]) => void
  stashed_changes: StashedChangesItem[]
  on_stashed_changes_item_click: (item: StashedChangesItem) => void
  on_stashed_changes_item_remove: (created_at: number) => void
  selected_history_item_created_at?: number
  on_selected_history_item_change: (created_at: number) => void
}

export const Home: React.FC<Props> = (props) => {
  const { t } = use_translation()
  const is_landscape = use_is_landscape()
  const [active_workspace_root, set_active_workspace_root] = useState<string>()
  const [active_tab, set_active_tab] = useState<'tasks' | 'notes'>('tasks')
  const {
    has_scrolled_past_target_button,
    has_sticky_transition,
    target_ref,
    handle_scroll,
    handle_transition_end
  } = use_has_scrolled_past_target_button(props.is_active, is_landscape)

  const { is_alt_pressed, clear_keys } = use_keyboard_shortcuts({
    is_active: props.is_active,
    targets_order: props.targets_order,
    on_web_click: props.on_web_click,
    on_api_click: props.on_api_click,
    on_cli_click: props.on_cli_click
  })

  const {
    tasks,
    handle_reorder,
    handle_change,
    handle_add,
    handle_add_subtask,
    handle_delete
  } = use_tasks(props.vscode)

  const { notes, handle_note_change, handle_note_blur } = use_notes(
    props.vscode
  )

  const roots = Array.from(
    new Set([...Object.keys(tasks), ...Object.keys(notes)])
  )
  const active_root =
    active_workspace_root && roots.includes(active_workspace_root)
      ? active_workspace_root
      : roots[0] || active_workspace_root || ''

  const header_targets_ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handle_message = (event: MessageEvent<BackendMessage>) => {
      const message = event.data
      if (message.command === 'TASKS_WORKSPACE_PICKED') {
        set_active_workspace_root(message.root)
      }
    }
    window.addEventListener('message', handle_message)
    return () => window.removeEventListener('message', handle_message)
  }, [])

  const target_items: Record<
    Target,
    Omit<UiTargetButtons.Item<Target>, 'keycap_char'>
  > = {
    WEB: {
      id: 'WEB',
      label: 'WEB',
      description: props.is_connected
        ? t('home.target.web.description-connected')
        : t('home.target.web.description'),
      on_click: () => {
        clear_keys()
        props.on_web_click()
      },
      hover_color: props.web_prompt_type === 'edit' ? 'blue' : 'purple'
    },
    API: {
      id: 'API',
      label: 'API',
      description: t('home.target.api.description'),
      on_click: () => {
        clear_keys()
        props.on_api_click()
      },
      hover_color: props.api_prompt_type === 'edit' ? 'blue' : 'purple'
    },
    CLI: {
      id: 'CLI',
      label: 'CLI',
      description: t('home.target.cli.description'),
      on_click: () => {
        clear_keys()
        props.on_cli_click()
      },
      hover_color: props.cli_prompt_type === 'edit' ? 'blue' : 'purple'
    }
  }

  const ordered_target_items = props.targets_order.map((target, index) => ({
    ...target_items[target],
    keycap_char: is_alt_pressed ? (index + 1).toString() : undefined
  }))

  const header = (
    <div className={styles.header}>
      <div
        className={cn(styles.header__normal, {
          [styles['header__normal--hidden']]: has_scrolled_past_target_button,
          [styles['header__normal--transition']]: has_sticky_transition
        })}
      >
        <div className={styles.header__icon}>
          <span className="codicon codicon-home" />
        </div>
        <div className={styles.header__links}>
          {/* <CompactableActionButton
            label={discord_label}
            href="https://discord.gg/KJySXsrSX5"
            icon="DISCORD"
            is_compact={is_landscape || compact_step >= 1}
          />
          <CompactableActionButton
            label={coffee_label}
            on_click={props.on_donate_click}
            codicon="coffee"
            is_compact={is_landscape || compact_step >= 2}
          /> */}
          {is_landscape && (
            <div
              style={{
                visibility: 'hidden',
                pointerEvents: 'none'
              }}
            >
              <div className={styles.header__icon}>
                <span className="codicon codicon-home" />
              </div>
            </div>
          )}
        </div>
      </div>

      {!is_landscape && (
        <div
          ref={header_targets_ref}
          className={cn(styles.header__targets, {
            [styles['header__targets--visible']]:
              has_scrolled_past_target_button,
            [styles['header__targets--transition']]: has_sticky_transition
          })}
          onTransitionEnd={(e) => {
            if (e.target === e.currentTarget && e.propertyName === 'opacity') {
              handle_transition_end()
            }
          }}
        >
          {ordered_target_items.map((item) => (
            <UiTargetButton
              key={item.id}
              label={item.label}
              on_click={item.on_click}
              is_compact
              hover_color={item.hover_color}
              keycap_char={item.keycap_char}
            />
          ))}
        </div>
      )}
    </div>
  )

  const update_section = props.update_info.is_available ? (
    <>
      <div className={styles.inner__update}>
        <UiUpdateAvailable
          on_update={() =>
            post_message(props.vscode, { command: 'UPDATE_EXTENSION' })
          }
          is_updating={props.update_info.is_updating}
          current_version={props.version}
          latest_version={props.update_info.latest_version}
          translations={{
            title: t('home.update.title'),
            button: t('home.update.button'),
            updating: t('home.update.updating'),
            age: props.update_info.current_version_age_days ? (
              <Translation
                id={
                  props.update_info.current_version_age_days === 1
                    ? 'home.update.age.singular'
                    : 'home.update.age'
                }
                components={{
                  days: props.update_info.current_version_age_days.toString()
                }}
              />
            ) : undefined,
            changelog: (
              <a
                href="#"
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  post_message(props.vscode, {
                    command: 'OPEN_WEBSITE',
                    url: `https://github.com/CodeWebChat/CWC/releases#release-${props.update_info.latest_version}`
                  })
                }}
              >
                {t('home.update.open-changelog')}
              </a>
            )
          }}
        />
      </div>
      <UiSpacer height={6} />
    </>
  ) : null

  const stashed_changes_section =
    props.stashed_changes.length > 0 ? (
      <UiStashedChanges
        stashed_changes={props.stashed_changes}
        on_stashed_changes_item_click={props.on_stashed_changes_item_click}
        on_stashed_changes_item_remove={props.on_stashed_changes_item_remove}
        selected_history_item_created_at={
          props.selected_history_item_created_at
        }
        on_selected_history_item_change={props.on_selected_history_item_change}
        translations={{
          no_instructions: t('main.no-instructions'),
          drop: t('changes-review.drop')
        }}
      />
    ) : null

  const targets_section = (
    <div className={styles.inner__targets} ref={target_ref}>
      <UiTargetButtons
        items={ordered_target_items}
        on_reorder={props.on_targets_reorder}
      />
    </div>
  )

  const notes_for_root = notes[active_root] || ''

  const notes_section = (
    <div className={styles.inner__notes}>
      <UiNotes
        value={notes_for_root}
        on_change={(v) => handle_note_change(active_root, v)}
        on_blur={handle_note_blur}
        placeholder={t('home.notes.placeholder')}
      />
    </div>
  )

  const tasks_section = (
    <>
      <UiTabs
        tabs={[
          { id: 'tasks', label: t('home.tasks') },
          { id: 'notes', label: t('home.notes') }
        ]}
        active_tab={active_tab}
        on_tab_change={(id) => set_active_tab(id as any)}
        actions={
          <>
            {roots.length > 1 && (
              <div className={styles['inner__workspace-dropdown']}>
                <div
                  className={styles['inner__workspace-dropdown__button']}
                  onClick={(e) => {
                    e.stopPropagation()
                    post_message(props.vscode, {
                      command: 'PICK_TASKS_WORKSPACE',
                      roots,
                      active_root
                    })
                  }}
                  title={t('home.folder')}
                >
                  <span
                    className={
                      styles['inner__workspace-dropdown__button__text']
                    }
                  >
                    {active_root?.split(/[\\/]/).pop() || active_root}
                  </span>
                  <span
                    className={cn(
                      'codicon codicon-unfold',
                      styles['inner__workspace-dropdown__button__icon']
                    )}
                  />
                </div>
              </div>
            )}
          </>
        }
      />

      <div style={{ display: active_tab === 'tasks' ? 'block' : 'none' }}>
        <UiSpacer height={4} />
        <div className={styles.inner__tasks}>
          <UiTasks
            tasks={tasks[active_root] || []}
            on_reorder={(new_tasks) => handle_reorder(active_root, new_tasks)}
            on_change={(updated_task) => {
              handle_change(active_root, tasks[active_root] || [], updated_task)
            }}
            on_add={(timestamp) => {
              handle_add(active_root, tasks[active_root] || [], timestamp)
            }}
            on_add_subtask={(parent_task, timestamp) => {
              handle_add_subtask(
                active_root,
                tasks[active_root] || [],
                parent_task,
                timestamp
              )
            }}
            on_delete={(timestamp) => {
              handle_delete(active_root, timestamp)
            }}
            translations={{
              placeholder: t('home.tasks.placeholder'),
              add_new: t('home.tasks.add-new')
            }}
          />
        </div>
      </div>

      <div style={{ display: active_tab === 'notes' ? 'block' : 'none' }}>
        <UiSpacer height={10} />
        {notes_section}
      </div>
    </>
  )

  const footer = (
    <div className={styles['bottom-wrapper']}>
      <div className={styles.bottom}>
        <div className={styles.bottom__links}>
          <div className={styles.bottom__version}>
            <a
              href="#"
              onClick={(e) => {
                e.preventDefault()
                post_message(props.vscode, {
                  command: 'OPEN_WEBSITE',
                  url: `https://github.com/CodeWebChat/CWC/releases#release-${props.version}`
                })
              }}
            >
              {props.version}
            </a>
          </div>
          <div>
            <Translation
              id="home.footer.copyright"
              components={{
                year: new Date().getFullYear().toString(),
                link: (
                  <a
                    href="#"
                    onClick={(e) => {
                      e.preventDefault()
                      post_message(props.vscode, {
                        command: 'OPEN_WEBSITE',
                        url: 'https://x.com/robertpiosik'
                      })
                    }}
                  >
                    Robert Piosik
                  </a>
                )
              }}
            />
          </div>
        </div>
      </div>
    </div>
  )

  if (is_landscape) {
    return (
      <div className={styles.landscape}>
        <div
          className={`${styles.landscape__column} ${styles['landscape__column--header']}`}
        >
          {header}
        </div>
        <div
          className={`${styles.landscape__column} ${styles['landscape__column--targets']}`}
        >
          <UiScrollable top_shadow>
            <div className={styles.content}>
              <div className={styles.inner}>
                <UiSpacer height={6} />
                {update_section}
                {stashed_changes_section}
                {targets_section}
                <UiSpacer height={6} />
              </div>
            </div>
          </UiScrollable>
        </div>
        <div
          className={`${styles.landscape__column} ${styles['landscape__column--tasks']}`}
        >
          <UiScrollable top_shadow>
            <div className={styles.content}>
              <div className={styles.inner}>
                <UiSpacer height={6} />
                {tasks_section}
              </div>
              {footer}
            </div>
          </UiScrollable>
        </div>
      </div>
    )
  }

  return (
    <>
      {header}
      <UiScrollable on_scroll={handle_scroll} top_shadow>
        <div className={styles.content}>
          <div className={styles.inner}>
            <UiSpacer height={2} />
            {update_section}
            {stashed_changes_section}
            {targets_section}
            <UiSpacer height={10} />
            {tasks_section}
          </div>
          {footer}
        </div>
      </UiScrollable>
    </>
  )
}
