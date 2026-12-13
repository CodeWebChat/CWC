import { FieldGroup } from './FieldGroup'
import { Field } from '../Field'

export default {
  component: FieldGroup
}

export const Default = () => (
  <div style={{ width: '300px' }}>
    <FieldGroup label="General Settings">
      <Field label="Name">
        <div
          style={{
            height: '24px',
            border: '1px solid var(--vscode-input-border)',
            background: 'var(--vscode-input-background)'
          }}
        />
      </Field>
      <Field label="Description">
        <div
          style={{
            height: '24px',
            border: '1px solid var(--vscode-input-border)',
            background: 'var(--vscode-input-background)'
          }}
        />
      </Field>
    </FieldGroup>
  </div>
)
