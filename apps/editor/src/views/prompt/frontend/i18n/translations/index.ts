import { header } from './header'
import { home } from './home'
import { configurations } from './configurations'
import { actions } from './actions'
import { prompt_field } from './prompt-field'
import { main } from './main'
import { selected_files } from './selected-files'
import { footer } from './footer'
import { modals } from './modals'
import { edits_review } from './edits-review'

export const translations = {
  ...header,
  ...home,
  ...configurations,
  ...actions,
  ...prompt_field,
  ...footer,
  ...modals,
  ...main,
  ...selected_files,
  ...edits_review
}
