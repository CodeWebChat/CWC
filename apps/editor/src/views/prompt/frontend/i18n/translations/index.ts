import { header } from './header'
import { home } from './home'
import { configurations } from './configurations'
import { actions } from './actions'
import { prompt_field } from './prompt-field'
import { main } from './main'
import { selected_files } from './selected-files'
import { footer } from './footer'
import { layout } from './layout'
import { modals } from './modals'
import { code_review } from './code-review'

export const translations = {
  ...header,
  ...home,
  ...configurations,
  ...actions,
  ...prompt_field,
  ...footer,
  ...layout,
  ...modals,
  ...main,
  ...selected_files,
  ...code_review
}
