import { Page } from './Page'

export default {
  component: Page
}

export const Primary = () => (
  <Page
    title="Lorem ipsum"
    left_actions={[{ icon: 'chevron-left', on_click: () => {} }]}
    right_actions={[
      { icon: 'close', on_click: () => {} },
      { icon: 'check', on_click: () => {} }
    ]}
    footer_slot={'footer slot'}
  >
    <div style={{ padding: '12px' }}>
      <p>
        This is a sample page content. Use the <strong>left_actions</strong> and{' '}
        <strong>right_actions</strong> props to render icon buttons in the
        header.
      </p>
    </div>
  </Page>
)
