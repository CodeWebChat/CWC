import { DimmedTextButton } from './DimmedTextButton'

export default {
  component: DimmedTextButton,
  decorators: [
    (Story: any) => (
      <div
        style={{
          padding: '1rem',
          backgroundColor: 'var(--vscode-sideBar-background)'
        }}
      >
        <Story />
      </div>
    )
  ]
}

export const Primary = () => (
  <DimmedTextButton
    on_click={() => console.log('DimmedTextButton clicked')}
    title="This is a tooltip"
  >
    Show more
  </DimmedTextButton>
)

export const Disabled = () => (
  <DimmedTextButton
    on_click={() => console.log('This will not be called')}
    disabled
  >
    Disabled button
  </DimmedTextButton>
)
