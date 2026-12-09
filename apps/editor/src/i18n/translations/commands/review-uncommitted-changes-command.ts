export const translations = {
  'command.review-uncommitted-changes-command.disabled-during-preview': {
    en: 'Reviewing uncommitted changes is disabled during an active code review.',
    pl: 'Przeglądanie niezatwierdzonych zmian jest niedostępne podczas aktywnego przeglądu kodu.',
    'zh-cn': '在活动代码审查期间禁用审查未提交的更改。',
    ja: 'アクティブなコードレビュー中は未コミットの変更のレビューが無効になります。',
    'zh-tw': '在活動程式碼審查期間，已停用檢視未提交的變更。',
    de: 'Das Überprüfen nicht committeter Änderungen ist während eines aktiven Code-Reviews deaktiviert.',
    es: 'La revisión de cambios sin confirmar está deshabilitada durante una revisión de código activa.',
    fr: 'La revue des modifications non validées est désactivée pendant une revue de code active.',
    'pt-br':
      'A revisão de alterações não confirmadas está desativada durante uma revisão de código ativa.',
    ru: 'Проверка незафиксированных изменений отключена во время активной проверки кода.',
    ko: '활성 코드 리뷰 중에는 커밋되지 않은 변경 사항을 검토할 수 없습니다.',
    it: 'La revisione delle modifiche non confermate è disabilitata durante una revisione del codice attiva.',
    tr: 'Aktif kod incelemesi sırasında işlenmemiş değişiklikleri inceleme devre dışıdır.',
    cs: 'Kontrola nepotvrzených změn je během aktivní revize kódu zakázána.',
    hu: 'A nem véglegesített változások ellenőrzése letiltva van aktív kódellenőrzés közben.',
    bg: 'Прегледът на непотвърдени промени е деактивиран по време на активен преглед на код.'
  },
  'command.review-uncommitted-changes-command.info.no-changes': {
    en: 'No staged or unstaged changes found to review.',
    pl: 'Nie znaleziono żadnych przygotowanych ani nieprzygotowanych zmian do przeglądu.',
    'zh-cn': '未找到可审查的已暂存或未暂存更改。',
    ja: 'レビュー対象のステージ済みまたは未ステージの変更が見つかりませんでした。',
    'zh-tw': '找不到可檢視的已暫存或未暫存變更。',
    de: 'Keine vorgemerkten oder nicht vorgemerkten Änderungen zum Überprüfen gefunden.',
    es: 'No se encontraron cambios preparados ni sin preparar para revisar.',
    fr: 'Aucun changement indexé ou non indexé trouvé à examiner.',
    'pt-br':
      'Nenhuma alteração preparada ou não preparada encontrada para revisar.',
    ru: 'Не найдено индексированных или неиндексированных изменений для проверки.',
    ko: '검토할 스테이징되거나 스테이징되지 않은 변경 사항을 찾을 수 없습니다.',
    it: 'Nessuna modifica preparata o non preparata trovata da revisionare.',
    tr: 'İncelenecek hazırlanmış veya hazırlanmamış değişiklik bulunamadı.',
    cs: 'Nebyly nalezeny žádné připravené ani nepřipravené změny ke kontrole.',
    hu: 'Nem találhatók előkészített vagy nem előkészített változások az ellenőrzéshez.',
    bg: 'Не са намерени подготвени или неподготвени промени за преглед.'
  },
  'command.review-uncommitted-changes-command.error.failed': {
    en: 'Failed to review uncommitted changes: {error}',
    pl: 'Nie udało się przejrzeć niezatwierdzonych zmian: {error}',
    'zh-cn': '审查未提交的更改失败：{error}',
    ja: '未コミットの変更のレビューに失敗しました: {error}',
    'zh-tw': '無法檢視未提交的變更：{error}',
    de: 'Fehler beim Überprüfen nicht committeter Änderungen: {error}',
    es: 'Error al revisar los cambios sin confirmar: {error}',
    fr: 'Échec de la revue des modifications non validées : {error}',
    'pt-br': 'Falha ao revisar alterações não confirmadas: {error}',
    ru: 'Не удалось проверить незафиксированные изменения: {error}',
    ko: '커밋되지 않은 변경 사항을 검토하는 데 실패했습니다: {error}',
    it: 'Impossibile revisionare le modifiche non confermate: {error}',
    tr: 'İşlenmemiş değişiklikler incelenemedi: {error}',
    cs: 'Nepodařilo se zkontrolovat nepotvrzené změny: {error}',
    hu: 'Nem sikerült ellenőrizni a nem véglegesített változásokat: {error}',
    bg: 'Неуспешен преглед на непотвърдени промени: {error}'
  }
} as const
