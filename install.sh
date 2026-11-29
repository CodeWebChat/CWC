#!/usr/bin/env bash
set -e

TARGET_SCHEME=""
LANGUAGE="en"
TAG_NAME=""

while [[ "$#" -gt 0 ]]; do
  case "$1" in
    --editor) TARGET_SCHEME="$2"; shift 2 ;;
    --lang) LANGUAGE="$2"; shift 2 ;;
    --tag) TAG_NAME="$2"; shift 2 ;;
    *) shift ;;
  esac
done

msg_error="Error:"
msg_git_required="git is required but not installed."
msg_node_required="Failed to find a compatible Node.js version and no supported version manager (nvm, fnm, n) could switch it."
msg_no_editors="No supported editors found in your PATH."
msg_invalid="Invalid choice. Exiting."
msg_all_editors="All detected editors"
msg_quit="Quit"
msg_select_install="Select where to install CWC to: "
msg_cancelled="Installation cancelled."
msg_step_cloning="Cloning repository"
msg_step_deps="Installing dependencies"
msg_step_build="Building extension"
msg_step_install="Installing to"
msg_vsix_error="VSIX file was not generated."
msg_install_fail="Failed to install to"
msg_success="Successfully installed to"
msg_deps_retry="Dependency installation failed. Cleaning up and retrying..."

case "$LANGUAGE" in
  pl*)
    msg_error="Błąd:"
    msg_git_required="git jest wymagany, ale nie jest zainstalowany."
    msg_node_required="Nie znaleziono kompatybilnej wersji Node.js i żaden obsługiwany menedżer wersji (nvm, fnm, n) nie mógł jej przełączyć."
    msg_no_editors="W zmiennej PATH nie znaleziono obsługiwanych edytorów."
    msg_invalid="Nieprawidłowy wybór. Zakończenie."
    msg_all_editors="Wszystkie wykryte edytory"
    msg_quit="Wyjdź"
    msg_select_install="Wybierz, gdzie zainstalować CWC: "
    msg_cancelled="Instalacja anulowana."
    msg_step_cloning="Klonowanie repozytorium"
    msg_step_deps="Instalowanie zależności"
    msg_step_build="Budowanie rozszerzenia"
    msg_step_install="Instalowanie w"
    msg_vsix_error="Plik VSIX nie został wygenerowany."
    msg_install_fail="Nie udało się zainstalować w"
    msg_success="Pomyślnie zainstalowano w"
    msg_deps_retry="Instalacja zależności nie powiodła się. Czyszczenie i ponawianie próby..."
    ;;
  zh-tw* | zh-hk*)
    msg_error="錯誤："
    msg_git_required="需要 git 但尚未安裝。"
    msg_node_required="找不到相容的 Node.js 版本，且沒有支援的版本管理工具 (nvm, fnm, n) 可以切換。"
    msg_no_editors="在你的 PATH 中找不到支援的編輯器。"
    msg_invalid="無效的選擇。退出中。"
    msg_all_editors="所有偵測到的編輯器"
    msg_quit="退出"
    msg_select_install="選擇要安裝 CWC 的位置： "
    msg_cancelled="安裝已取消。"
    msg_step_cloning="正在複製儲存庫"
    msg_step_deps="正在安裝依賴套件"
    msg_step_build="正在建立擴充功能"
    msg_step_install="正在安裝至"
    msg_vsix_error="未產生 VSIX 檔案。"
    msg_install_fail="無法安裝至"
    msg_success="成功安裝至"
    msg_deps_retry="依賴套件安裝失敗。正在清理並重試..."
    ;;
  zh*)
    msg_error="错误："
    msg_git_required="需要 git 但尚未安装。"
    msg_node_required="找不到兼容的 Node.js 版本，并且没有支持的版本管理器 (nvm, fnm, n) 可以切换它。"
    msg_no_editors="在您的 PATH 中未找到支持的编辑器。"
    msg_invalid="无效的选择。正在退出。"
    msg_all_editors="所有检测到的编辑器"
    msg_quit="退出"
    msg_select_install="选择将 CWC 安装到哪里： "
    msg_cancelled="安装已取消。"
    msg_step_cloning="正在克隆仓库"
    msg_step_deps="正在安装依赖"
    msg_step_build="正在构建扩展"
    msg_step_install="正在安装到"
    msg_vsix_error="未生成 VSIX 文件。"
    msg_install_fail="未能安装到"
    msg_success="成功安装到"
    msg_deps_retry="依赖安装失败。正在清理并重试..."
    ;;
  ja*)
    msg_error="エラー:"
    msg_git_required="gitが必要ですが、インストールされていません。"
    msg_node_required="互換性のあるNode.jsバージョンが見つからず、サポートされているバージョンマネージャー (nvm, fnm, n) でも切り替えられませんでした。"
    msg_no_editors="PATHにサポートされているエディターが見つかりません。"
    msg_invalid="無効な選択です。終了します。"
    msg_all_editors="検出されたすべてのエディター"
    msg_quit="終了"
    msg_select_install="CWCのインストール先を選択してください: "
    msg_cancelled="インストールがキャンセルされました。"
    msg_step_cloning="リポジトリをクローン中"
    msg_step_deps="依存関係をインストール中"
    msg_step_build="拡張機能をビルド中"
    msg_step_install="インストール中:"
    msg_vsix_error="VSIXファイルが生成されませんでした。"
    msg_install_fail="インストールに失敗しました:"
    msg_success="正常にインストールされました:"
    msg_deps_retry="依存関係のインストールに失敗しました。クリーンアップして再試行中..."
    ;;
  de*)
    msg_error="Fehler:"
    msg_git_required="git wird benötigt, ist aber nicht installiert."
    msg_node_required="Es konnte keine kompatible Node.js-Version gefunden werden und kein unterstützter Versionsmanager (nvm, fnm, n) konnte sie wechseln."
    msg_no_editors="Keine unterstützten Editoren in Ihrem PATH gefunden."
    msg_invalid="Ungültige Auswahl. Beenden."
    msg_all_editors="Alle erkannten Editoren"
    msg_quit="Beenden"
    msg_select_install="Wählen Sie aus, wo CWC installiert werden soll: "
    msg_cancelled="Installation abgebrochen."
    msg_step_cloning="Repository klonen"
    msg_step_deps="Abhängigkeiten installieren"
    msg_step_build="Erweiterung erstellen"
    msg_step_install="Installieren in"
    msg_vsix_error="VSIX-Datei wurde nicht generiert."
    msg_install_fail="Fehler bei der Installation in"
    msg_success="Erfolgreich installiert in"
    msg_deps_retry="Fehler bei der Installation der Abhängigkeiten. Aufräumen und erneuter Versuch..."
    ;;
  es*)
    msg_error="Error:"
    msg_git_required="Se requiere git pero no está instalado."
    msg_node_required="No se pudo encontrar una versión compatible de Node.js y ningún administrador de versiones soportado (nvm, fnm, n) pudo cambiarla."
    msg_no_editors="No se encontraron editores soportados en su PATH."
    msg_invalid="Elección inválida. Saliendo."
    msg_all_editors="Todos los editores detectados"
    msg_quit="Salir"
    msg_select_install="Seleccione dónde instalar CWC: "
    msg_cancelled="Instalación cancelada."
    msg_step_cloning="Clonando repositorio"
    msg_step_deps="Instalando dependencias"
    msg_step_build="Construyendo extensión"
    msg_step_install="Instalando en"
    msg_vsix_error="No se generó el archivo VSIX."
    msg_install_fail="Fallo al instalar en"
    msg_success="Instalado correctamente en"
    msg_deps_retry="La instalación de dependencias falló. Limpiando y reintentando..."
    ;;
  fr*)
    msg_error="Erreur :"
    msg_git_required="git est requis mais n'est pas installé."
    msg_node_required="Impossible de trouver une version compatible de Node.js et aucun gestionnaire de versions pris en charge (nvm, fnm, n) n'a pu la modifier."
    msg_no_editors="Aucun éditeur pris en charge trouvé dans votre PATH."
    msg_invalid="Choix invalide. Sortie."
    msg_all_editors="Tous les éditeurs détectés"
    msg_quit="Quitter"
    msg_select_install="Choisissez où installer CWC : "
    msg_cancelled="Installation annulée."
    msg_step_cloning="Clonage du dépôt"
    msg_step_deps="Installation des dépendances"
    msg_step_build="Construction de l'extension"
    msg_step_install="Installation sur"
    msg_vsix_error="Le fichier VSIX n'a pas été généré."
    msg_install_fail="Échec de l'installation sur"
    msg_success="Installé avec succès sur"
    msg_deps_retry="L'installation des dépendances a échoué. Nettoyage et nouvelle tentative..."
    ;;
  pt*)
    msg_error="Erro:"
    msg_git_required="git é necessário mas não está instalado."
    msg_node_required="Falha ao encontrar uma versão compatível do Node.js e nenhum gerenciador de versões suportado (nvm, fnm, n) pôde alterná-la."
    msg_no_editors="Nenhum editor suportado encontrado no seu PATH."
    msg_invalid="Escolha inválida. Saindo."
    msg_all_editors="Todos os editores detectados"
    msg_quit="Sair"
    msg_select_install="Selecione onde instalar o CWC: "
    msg_cancelled="Instalação cancelada."
    msg_step_cloning="Clonando repositório"
    msg_step_deps="Instalando dependências"
    msg_step_build="Construindo extensão"
    msg_step_install="Instalando no"
    msg_vsix_error="O arquivo VSIX não foi gerado."
    msg_install_fail="Falha ao instalar no"
    msg_success="Instalado com sucesso no"
    msg_deps_retry="A instalação das dependências falhou. Limpando e tentando novamente..."
    ;;
  ru*)
    msg_error="Ошибка:"
    msg_git_required="git обязателен, но не установлен."
    msg_node_required="Не удалось найти совместимую версию Node.js, и ни один поддерживаемый менеджер версий (nvm, fnm, n) не смог её переключить."
    msg_no_editors="В вашем PATH не найдено поддерживаемых редакторов."
    msg_invalid="Неверный выбор. Выход."
    msg_all_editors="Все обнаруженные редакторы"
    msg_quit="Выход"
    msg_select_install="Выберите, куда установить CWC: "
    msg_cancelled="Установка отменена."
    msg_step_cloning="Клонирование репозитория"
    msg_step_deps="Установка зависимостей"
    msg_step_build="Сборка расширения"
    msg_step_install="Установка в"
    msg_vsix_error="Файл VSIX не был сгенерирован."
    msg_install_fail="Не удалось установить в"
    msg_success="Успешно установлено в"
    msg_deps_retry="Сбой установки зависимостей. Очистка и повторная попытка..."
    ;;
  ko*)
    msg_error="오류:"
    msg_git_required="git이 필요하지만 설치되지 않았습니다."
    msg_node_required="호환되는 Node.js 버전을 찾지 못했으며 지원되는 버전 관리자(nvm, fnm, n)로 전환할 수 없습니다."
    msg_no_editors="PATH에서 지원되는 편집기를 찾을 수 없습니다."
    msg_invalid="잘못된 선택입니다. 종료합니다."
    msg_all_editors="감지된 모든 편집기"
    msg_quit="종료"
    msg_select_install="CWC를 설치할 위치 선택: "
    msg_cancelled="설치가 취소되었습니다."
    msg_step_cloning="리포지토리 복제 중"
    msg_step_deps="종속성 설치 중"
    msg_step_build="확장 프로그램 빌드 중"
    msg_step_install="설치 중:"
    msg_vsix_error="VSIX 파일이 생성되지 않았습니다."
    msg_install_fail="설치 실패:"
    msg_success="성공적으로 설치되었습니다:"
    msg_deps_retry="종속성 설치에 실패했습니다. 정리 및 재시도 중..."
    ;;
  it*)
    msg_error="Errore:"
    msg_git_required="git è richiesto ma non è installato."
    msg_node_required="Impossibile trovare una versione di Node.js compatibile e nessun gestore di versioni supportato (nvm, fnm, n) ha potuto modificarla."
    msg_no_editors="Nessun editor supportato trovato nel tuo PATH."
    msg_invalid="Scelta non valida. Uscita."
    msg_all_editors="Tutti gli editor rilevati"
    msg_quit="Esci"
    msg_select_install="Seleziona dove installare CWC: "
    msg_cancelled="Installazione annullata."
    msg_step_cloning="Clonazione repository"
    msg_step_deps="Installazione dipendenze"
    msg_step_build="Costruzione estensione"
    msg_step_install="Installazione su"
    msg_vsix_error="Il file VSIX non è stato generato."
    msg_install_fail="Installazione non riuscita su"
    msg_success="Installato con successo su"
    msg_deps_retry="Installazione delle dipendenze non riuscita. Pulizia e nuovo tentativo..."
    ;;
  tr*)
    msg_error="Hata:"
    msg_git_required="git gerekli ancak yüklü değil."
    msg_node_required="Uyumlu bir Node.js sürümü bulunamadı ve desteklenen hiçbir sürüm yöneticisi (nvm, fnm, n) geçiş yapamadı."
    msg_no_editors="PATH'inizde desteklenen hiçbir düzenleyici bulunamadı."
    msg_invalid="Geçersiz seçim. Çıkılıyor."
    msg_all_editors="Algılanan tüm düzenleyiciler"
    msg_quit="Çıkış"
    msg_select_install="CWC'nin nereye kurulacağını seçin: "
    msg_cancelled="Kurulum iptal edildi."
    msg_step_cloning="Depo kopyalanıyor"
    msg_step_deps="Bağımlılıklar yükleniyor"
    msg_step_build="Uzantı oluşturuluyor"
    msg_step_install="Şuraya kuruluyor:"
    msg_vsix_error="VSIX dosyası oluşturulmadı."
    msg_install_fail="Şuraya kurulum başarısız:"
    msg_success="Şuraya başarıyla kuruldu:"
    msg_deps_retry="Bağımlılık yüklemesi başarısız oldu. Temizleniyor ve yeniden deneniyor..."
    ;;
  cs*)
    msg_error="Chyba:"
    msg_git_required="git je vyžadován, ale není nainstalován."
    msg_node_required="Nepodařilo se najít kompatibilní verzi Node.js a žádný podporovaný správce verzí (nvm, fnm, n) ji nedokázal přepnout."
    msg_no_editors="Ve vaší proměnné PATH nebyly nalezeny žádné podporované editory."
    msg_invalid="Neplatná volba. Ukončování."
    msg_all_editors="Všechny zjištěné editory"
    msg_quit="Ukončit"
    msg_select_install="Vyberte, kam nainstalovat CWC: "
    msg_cancelled="Instalace zrušena."
    msg_step_cloning="Klonování repozitáře"
    msg_step_deps="Instalace závislostí"
    msg_step_build="Sestavování rozšíření"
    msg_step_install="Instalace do"
    msg_vsix_error="Soubor VSIX nebyl vygenerován."
    msg_install_fail="Nepodařilo se nainstalovat do"
    msg_success="Úspěšně nainstalováno do"
    msg_deps_retry="Instalace závislostí selhala. Probíhá čištění a nový pokus..."
    ;;
  hu*)
    msg_error="Hiba:"
    msg_git_required="git szükséges, de nincs telepítve."
    msg_node_required="Nem sikerült kompatibilis Node.js verziót találni, és egyik támogatott verziókezelő (nvm, fnm, n) sem tudott átváltani rá."
    msg_no_editors="Nem található támogatott szerkesztő a PATH-ban."
    msg_invalid="Érvénytelen választás. Kilépés."
    msg_all_editors="Minden észlelt szerkesztő"
    msg_quit="Kilépés"
    msg_select_install="Válassza ki, hová telepítse a CWC-t: "
    msg_cancelled="Telepítés megszakítva."
    msg_step_cloning="Tároló klónozása"
    msg_step_deps="Függőségek telepítése"
    msg_step_build="Bővítmény fordítása"
    msg_step_install="Telepítés ide:"
    msg_vsix_error="A VSIX fájl nem jött létre."
    msg_install_fail="Nem sikerült telepíteni ide:"
    msg_success="Sikeresen telepítve ide:"
    msg_deps_retry="A függőségek telepítése sikertelen. Tisztítás és újrapróbálkozás..."
    ;;
  bg*)
    msg_error="Грешка:"
    msg_git_required="git е необходим, но не е инсталиран."
    msg_node_required="Не бе намерен съвместим Node.js и никой поддържан мениджър на версии (nvm, fnm, n) не можа да го превключи."
    msg_no_editors="Не са намерени поддържани редактори във вашия PATH."
    msg_invalid="Невалиден избор. Изход."
    msg_all_editors="Всички открити редактори"
    msg_quit="Изход"
    msg_select_install="Изберете къде да инсталирате CWC: "
    msg_cancelled="Инсталацията е отменена."
    msg_step_cloning="Клониране на хранилището"
    msg_step_deps="Инсталиране на зависимости"
    msg_step_build="Изграждане на разширението"
    msg_step_install="Инсталиране в"
    msg_vsix_error="VSIX файлът не бе създаден."
    msg_install_fail="Неуспешно инсталиране в"
    msg_success="Успешно инсталирано в"
    msg_deps_retry="Инсталирането на зависимостите е неуспешно. Почистване и нов опит..."
    ;;
esac

CWC_DIR="$HOME/.cwc"
ERROR_LOG="$CWC_DIR/error.log"
TEMP_LOG="$(mktemp 2>/dev/null || printf '%s' "/tmp/cwc-install-$$.log")"
INTERRUPTED=false

is_wsl() {
  grep -qi microsoft /proc/version 2>/dev/null
}

kill_spinner() {
  if [ -n "${SPINNER_PID:-}" ]; then
    kill "$SPINNER_PID" >/dev/null 2>&1 || true
    wait "$SPINNER_PID" 2>/dev/null || true
    SPINNER_PID=""
  fi
  tput cnorm 2>/dev/null || true
}

open_error_log() {
  if [ "$(uname -s)" = "Darwin" ]; then
    open "$ERROR_LOG" >/dev/null 2>&1 || true
  elif is_wsl && command -v wslpath >/dev/null 2>&1; then
    local win_path
    win_path="$(wslpath -w "$ERROR_LOG" 2>/dev/null || true)"
    if [ -n "$win_path" ]; then
      if command -v wslview >/dev/null 2>&1; then
        wslview "$ERROR_LOG" >/dev/null 2>&1 || true
      elif command -v notepad.exe >/dev/null 2>&1; then
        notepad.exe "$win_path" >/dev/null 2>&1 &
      elif command -v cmd.exe >/dev/null 2>&1; then
        cmd.exe /c start "" "$win_path" >/dev/null 2>&1 || true
      fi
    fi
  elif command -v xdg-open >/dev/null 2>&1 && { [ -n "${DISPLAY:-}" ] || [ -n "${WAYLAND_DISPLAY:-}" ]; }; then
    xdg-open "$ERROR_LOG" >/dev/null 2>&1 &
  fi
}

fail() {
  local message="$1"
  echo "$msg_error $message"
  printf '\n%s %s\n' "$msg_error" "$message" >> "$TEMP_LOG"
  exit 1
}

cleanup() {
  local exit_code=$?
  kill_spinner
  if [ "$exit_code" -ne 0 ] && [ "$INTERRUPTED" = false ]; then
    mkdir -p -m 700 "$CWC_DIR" 2>/dev/null || true
    chmod 700 "$CWC_DIR" 2>/dev/null || true
    if [ -f "$TEMP_LOG" ]; then
      mv -f "$TEMP_LOG" "$ERROR_LOG" 2>/dev/null || cp -f "$TEMP_LOG" "$ERROR_LOG" 2>/dev/null || true
    fi
    if [ -f "$ERROR_LOG" ]; then
      echo "Log: $ERROR_LOG"
      open_error_log
    fi
  else
    rm -f "$TEMP_LOG" 2>/dev/null || true
  fi
}

handle_interrupt() {
  INTERRUPTED=true
  exit 130
}

trap cleanup EXIT
trap handle_interrupt INT TERM

if ! command -v git &> /dev/null; then
  fail "$msg_git_required"
fi

is_wsl_windows_bin() {
  case "$1" in
    /mnt/[a-zA-Z]/*) return 0 ;;
    *) return 1 ;;
  esac
}

check_node_version() {
  local node_bin npm_bin
  node_bin=$(command -v node 2>/dev/null) || return 1
  npm_bin=$(command -v npm 2>/dev/null) || return 1
  if is_wsl_windows_bin "$node_bin" || is_wsl_windows_bin "$npm_bin"; then
    return 1
  fi
  local version
  version=$(node -v | sed 's/^v//' | cut -d. -f1)
  [ "$version" -ge 20 ]
}

try_nvm() { type nvm >/dev/null 2>&1 && nvm install 22 && nvm use 22; }
try_fnm() { command -v fnm >/dev/null 2>&1 && eval "$(fnm env)" && fnm install 22 && fnm use 22; }
try_n()   { command -v n >/dev/null 2>&1 && n 22; }
try_install_nvm() {
  local nvm_url="https://raw.githubusercontent.com/nvm-sh/nvm/v0.41.0/install.sh"
  if [ ! -s "$NVM_DIR/nvm.sh" ]; then
    if command -v curl >/dev/null 2>&1; then
      curl -fsSL "$nvm_url" | PROFILE=/dev/null bash
    elif command -v wget >/dev/null 2>&1; then
      wget -qO- "$nvm_url" | PROFILE=/dev/null bash
    else
      return 1
    fi
  fi
  [ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh" && nvm install 22 && nvm use 22
}

if ! check_node_version; then
  export NVM_DIR="$([ -z "${XDG_CONFIG_HOME-}" ] && printf %s "${HOME}/.nvm" || printf %s "${XDG_CONFIG_HOME}/nvm")"
  [ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"

  printf '\n=== Node.js setup ===\n' >> "$TEMP_LOG"
  if ! { try_nvm || try_fnm || try_n || try_install_nvm; } >> "$TEMP_LOG" 2>&1; then
    fail "$msg_node_required"
  fi
fi

AVAILABLE_EDITORS=()
EDITOR_PATHS=()
EDITOR_RUNNERS=()
EDITOR_SCHEMES=()

RESOLVED_PATH=""
RESOLVED_RUNNER=""

resolve_macos_editor() {
  local cmd="$1" app_name="$2" bundle_id="$3"
  local resolved app_path

  # Tier 1: PATH
  if resolved="$(command -v "$cmd" 2>/dev/null)" && [ -n "$resolved" ]; then
    RESOLVED_PATH="$resolved"
    RESOLVED_RUNNER="native"
    return 0
  fi

  # Tier 2: Standard .app paths
  for app_path in "/Applications/${app_name}.app" "$HOME/Applications/${app_name}.app"; do
    if [ -f "$app_path/Contents/Resources/app/bin/$cmd" ] && [ -x "$app_path/Contents/Resources/app/bin/$cmd" ]; then
      RESOLVED_PATH="$app_path/Contents/Resources/app/bin/$cmd"
      RESOLVED_RUNNER="native"
      return 0
    fi
  done

  # Tier 3: Spotlight lookup by CFBundleIdentifier
  if [ -n "$bundle_id" ] && command -v mdfind >/dev/null 2>&1; then
    while IFS= read -r app_path; do
      if [ -n "$app_path" ] && [ -f "$app_path/Contents/Resources/app/bin/$cmd" ] && [ -x "$app_path/Contents/Resources/app/bin/$cmd" ]; then
        RESOLVED_PATH="$app_path/Contents/Resources/app/bin/$cmd"
        RESOLVED_RUNNER="native"
        return 0
      fi
    done < <(mdfind "kMDItemCFBundleIdentifier == '$bundle_id'" 2>/dev/null || true)
  fi

  return 1
}

extract_desktop_exec() {
  local desktop_file="$1"
  local exec_line
  exec_line="$(sed -n 's/^Exec=//p' "$desktop_file" | head -n 1)"
  [ -n "$exec_line" ] || return 1

  if printf '%s' "$exec_line" | grep -q '^env[[:space:]]'; then
    exec_line="$(printf '%s' "$exec_line" | sed 's/^env[[:space:]][[:space:]]*//')"
    while printf '%s' "$exec_line" | grep -q '^[A-Za-z_][A-Za-z0-9_]*='; do
      exec_line="$(printf '%s' "$exec_line" | sed 's/^[A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*[[:space:]]*//')"
    done
  fi

  case "$exec_line" in
    \"*)
      printf '%s' "$exec_line" | sed -n 's/^"\([^"]*\)".*/\1/p'
      ;;
    \'*)
      printf '%s' "$exec_line" | sed -n "s/^'\([^']*\)'.*/\1/p"
      ;;
    *)
      printf '%s' "$exec_line" | sed 's/[[:space:]].*//'
      ;;
  esac
}

resolve_linux_editor() {
  local cmd="$1" scheme="$2" flatpak_id="$3" linux_dirs="$4" appimage_pattern="$5"
  local resolved desktop_name desktop_dir desktop_file exec_path exec_dir candidate dir_name

  # Tier 1: PATH
  if resolved="$(command -v "$cmd" 2>/dev/null)" && [ -n "$resolved" ]; then
    RESOLVED_PATH="$resolved"
    RESOLVED_RUNNER="native"
    return 0
  fi

  # Tier 2: XDG URI handler (.desktop entry)
  if command -v xdg-mime >/dev/null 2>&1; then
    desktop_name="$(xdg-mime query default "x-scheme-handler/$scheme" 2>/dev/null || true)"
    if [ -n "$desktop_name" ]; then
      for desktop_dir in \
        "${XDG_DATA_HOME:-$HOME/.local/share}/applications" \
        "/usr/local/share/applications" \
        "/usr/share/applications" \
        "/var/lib/snapd/desktop/applications"; do
        desktop_file="$desktop_dir/$desktop_name"
        if [ -f "$desktop_file" ]; then
          exec_path="$(extract_desktop_exec "$desktop_file" || true)"
          if [ -n "$exec_path" ] && [ "${exec_path#/}" != "$exec_path" ]; then
            exec_dir="$(dirname "$exec_path")"
            for candidate in "$exec_dir/bin/$cmd" "$exec_dir/resources/app/bin/$cmd"; do
              if [ -f "$candidate" ] && [ -x "$candidate" ]; then
                RESOLVED_PATH="$candidate"
                RESOLVED_RUNNER="native"
                return 0
              fi
            done
            if [ -f "$exec_path" ] && [ -x "$exec_path" ]; then
              case "$(basename "$exec_path")" in
                "$cmd"|*.[Aa][Pp][Pp][Ii][Mm][Aa][Gg][Ee])
                  RESOLVED_PATH="$exec_path"
                  RESOLVED_RUNNER="native"
                  return 0
                  ;;
              esac
            fi
          fi
          break
        fi
      done
    fi
  fi

  # Tier 3: Snap and Flatpak
  if [ -f "/snap/bin/$cmd" ] && [ -x "/snap/bin/$cmd" ]; then
    RESOLVED_PATH="/snap/bin/$cmd"
    RESOLVED_RUNNER="native"
    return 0
  fi

  if [ -n "$flatpak_id" ] && command -v flatpak >/dev/null 2>&1 && flatpak info "$flatpak_id" >/dev/null 2>&1; then
    RESOLVED_PATH="$flatpak_id"
    RESOLVED_RUNNER="flatpak"
    return 0
  fi

  # Tier 4: Known fallback paths and AppImages
  for candidate in "$HOME/.local/bin/$cmd" "/usr/local/bin/$cmd"; do
    if [ -f "$candidate" ] && [ -x "$candidate" ]; then
      RESOLVED_PATH="$candidate"
      RESOLVED_RUNNER="native"
      return 0
    fi
  done

  if [ -n "$linux_dirs" ]; then
    local old_ifs="$IFS"
    IFS=":"
    for dir_name in $linux_dirs; do
      IFS="$old_ifs"
      for candidate in \
        "/usr/share/${dir_name}/bin/${cmd}" \
        "/usr/share/${dir_name}/resources/app/bin/${cmd}" \
        "/opt/${dir_name}/bin/${cmd}" \
        "/opt/${dir_name}/resources/app/bin/${cmd}"; do
        if [ -f "$candidate" ] && [ -x "$candidate" ]; then
          RESOLVED_PATH="$candidate"
          RESOLVED_RUNNER="native"
          return 0
        fi
      done
    done
    IFS="$old_ifs"
  fi

  if [ -n "$appimage_pattern" ] && [ -d "$HOME/Applications" ]; then
    while IFS= read -r candidate; do
      if [ -n "$candidate" ] && [ -f "$candidate" ] && [ -x "$candidate" ]; then
        RESOLVED_PATH="$candidate"
        RESOLVED_RUNNER="native"
        return 0
      fi
    done < <(find "$HOME/Applications" -maxdepth 2 -type f -iname "*${appimage_pattern}*.appimage" 2>/dev/null | sort || true)
  fi

  return 1
}

resolve_wsl_editor() {
  local cmd="$1" scheme="$2" flatpak_id="$3" linux_dirs="$4" appimage_pattern="$5"
  local resolved reg_exe reg_hive reg_out raw_val win_exe wsl_exe wsl_dir candidate

  # Tier 1a: PATH (Windows interop or native Linux)
  if resolved="$(command -v "$cmd" 2>/dev/null)" && [ -n "$resolved" ]; then
    RESOLVED_PATH="$resolved"
    RESOLVED_RUNNER="native"
    return 0
  fi

  # Tier 1b: Windows Registry URI scheme -> WSL extensionless POSIX shim
  reg_exe=""
  if command -v reg.exe >/dev/null 2>&1; then
    reg_exe="reg.exe"
  elif [ -x "/mnt/c/Windows/System32/reg.exe" ]; then
    reg_exe="/mnt/c/Windows/System32/reg.exe"
  fi

  if [ -n "$reg_exe" ] && command -v wslpath >/dev/null 2>&1; then
    for reg_hive in HKCU HKLM; do
      reg_out="$("$reg_exe" query "${reg_hive}\\Software\\Classes\\${scheme}\\shell\\open\\command" /ve 2>/dev/null | tr -d '\r' || true)"
      raw_val="$(printf '%s\n' "$reg_out" | sed -n 's/.*REG_\(EXPAND_\)\{0,1\}SZ[[:space:]]*//p' | head -n 1)"
      [ -n "$raw_val" ] || continue

      win_exe=""
      if printf '%s' "$raw_val" | grep -q '^"'; then
        win_exe="$(printf '%s' "$raw_val" | sed -n 's/^"\([^"]*\.[Ee][Xx][Ee]\)".*/\1/p')"
      else
        win_exe="$(printf '%s' "$raw_val" | sed -n 's/^\([^[:space:]]*\.[Ee][Xx][Ee]\).*/\1/p')"
      fi
      [ -n "$win_exe" ] || continue

      wsl_exe="$(wslpath -u "$win_exe" 2>/dev/null || true)"
      [ -n "$wsl_exe" ] || continue
      wsl_dir="$(dirname "$wsl_exe")"

      for candidate in "$wsl_dir/bin/$cmd" "$wsl_dir/resources/app/bin/$cmd"; do
        if [ -f "$candidate" ] && [ -x "$candidate" ]; then
          RESOLVED_PATH="$candidate"
          RESOLVED_RUNNER="native"
          return 0
        fi
      done
    done
  fi

  # Tier 2: Native Linux fallback (e.g., WSLg Linux-installed editors)
  resolve_linux_editor "$cmd" "$scheme" "$flatpak_id" "$linux_dirs" "$appimage_pattern"
}

check_editor() {
  local name="$1" cmd="$2" scheme="$3" macos_app="$4" macos_bundle="$5" flatpak_id="$6" linux_dirs="$7" appimage_pattern="$8"
  RESOLVED_PATH=""
  RESOLVED_RUNNER=""

  if [ "$(uname -s)" = "Darwin" ]; then
    resolve_macos_editor "$cmd" "$macos_app" "$macos_bundle" || return 0
  elif is_wsl; then
    resolve_wsl_editor "$cmd" "$scheme" "$flatpak_id" "$linux_dirs" "$appimage_pattern" || return 0
  else
    resolve_linux_editor "$cmd" "$scheme" "$flatpak_id" "$linux_dirs" "$appimage_pattern" || return 0
  fi

  AVAILABLE_EDITORS+=("$name")
  EDITOR_PATHS+=("$RESOLVED_PATH")
  EDITOR_RUNNERS+=("$RESOLVED_RUNNER")
  EDITOR_SCHEMES+=("$scheme")
}

check_editor "VS Code" "code" "vscode" "Visual Studio Code" "com.microsoft.VSCode" "com.visualstudio.code" "code:visual-studio-code" ""
check_editor "VS Code Insiders" "code-insiders" "vscode-insiders" "Visual Studio Code - Insiders" "com.microsoft.VSCodeInsiders" "com.visualstudio.code.insiders" "code-insiders:visual-studio-code-insiders" ""
check_editor "VSCodium" "codium" "vscodium" "VSCodium" "com.vscodium" "com.vscodium.codium" "codium:vscodium" "vscodium"
check_editor "Cursor" "cursor" "cursor" "Cursor" "com.todesktop.230313mzl4w4u92" "" "cursor:Cursor" "cursor"
check_editor "Antigravity" "agy-ide" "antigravity-ide" "Antigravity" "com.google.antigravity" "" "antigravity:Antigravity:agy-ide" "antigravity"
check_editor "Devin" "devin-desktop" "devin" "Devin" "" "" "devin-desktop:devin:Devin" "devin"

if [ ${#AVAILABLE_EDITORS[@]} -eq 0 ]; then
  fail "$msg_no_editors"
fi

choice=""

if [ -n "$TARGET_SCHEME" ]; then
  for i in "${!EDITOR_SCHEMES[@]}"; do
    if [ "${EDITOR_SCHEMES[$i]}" = "$TARGET_SCHEME" ]; then
      choice=$((i + 1))
      break
    fi
  done
fi

invalid_choice() { fail "$msg_invalid"; }

if [ -z "$choice" ]; then
  echo ""
  for i in "${!AVAILABLE_EDITORS[@]}"; do
    echo "$((i+1))) ${AVAILABLE_EDITORS[$i]}"
  done
  echo "q) $msg_quit"
  echo ""

  if [ -c /dev/tty ]; then
    read -p "$msg_select_install" choice < /dev/tty
  else
    read -p "$msg_select_install" choice
  fi

  case "$choice" in
    q|Q) echo "$msg_cancelled"; exit 0 ;;
    ''|*[!0-9]*) invalid_choice ;;
    *) [ "$choice" -ge 1 ] && [ "$choice" -le ${#AVAILABLE_EDITORS[@]} ] || invalid_choice ;;
  esac
fi

ORIGINAL_DIR="$(pwd)"

start_spinner() {
  tput civis 2>/dev/null || true
  local delay=0.1
  local spinstr='|/-\'
  while :; do
    printf "\r%c" "$spinstr"
    spinstr="${spinstr:1}${spinstr:0:1}"
    sleep $delay
  done
}

stop_spinner() {
  local exit_code=$1
  kill_spinner
  if [ "$exit_code" -eq 0 ]; then
    printf "\r\033[32m\xE2\x9C\x94\033[0m\n"
  else
    printf "\r\033[31m\xE2\x9C\x98\033[0m\n"
  fi
}

mkdir -p -m 700 "$CWC_DIR"
chmod 700 "$CWC_DIR" 2>/dev/null || true

run_step() {
  local msg="$1"; shift
  printf "  %s..." "$msg"
  printf '\n=== %s ===\n' "$msg" >> "$TEMP_LOG"
  start_spinner &
  SPINNER_PID=$!
  if "$@" >> "$TEMP_LOG" 2>&1 < /dev/null; then
    stop_spinner 0
  else
    stop_spinner 1
    return 1
  fi
}

echo ""

has_valid_pnpm() {
  local pnpm_bin
  pnpm_bin=$(command -v pnpm 2>/dev/null) || return 1
  ! is_wsl_windows_bin "$pnpm_bin"
}

if ! has_valid_pnpm; then
  printf '\n=== Installing pnpm ===\n' >> "$TEMP_LOG"
  npm install -g pnpm >> "$TEMP_LOG" 2>&1 || true
  npm_prefix=$(npm prefix -g 2>/dev/null || true)
  if [ -n "$npm_prefix" ] && [ -d "$npm_prefix/bin" ]; then
    export PATH="$npm_prefix/bin:$PATH"
  fi
fi

if ! has_valid_pnpm; then
  mkdir -p "$CWC_DIR/.tools"
  npm install --prefix "$CWC_DIR/.tools" pnpm >> "$TEMP_LOG" 2>&1 || true
  export PATH="$CWC_DIR/.tools/node_modules/.bin:$PATH"
fi

if ! has_valid_pnpm; then
  fail "Failed to install pnpm."
fi

update_repo() {
  if [ -n "$TAG_NAME" ]; then
    git -C "$REPO_DIR" fetch --depth 1 origin "+refs/tags/$TAG_NAME:refs/tags/$TAG_NAME" --quiet && \
    git -C "$REPO_DIR" checkout --force "$TAG_NAME" --quiet
  else
    git -C "$REPO_DIR" fetch --depth 1 origin main --quiet && \
    git -C "$REPO_DIR" reset --hard FETCH_HEAD --quiet
  fi && \
  git -C "$REPO_DIR" clean -fd --quiet
}

clone_repo() {
  local clone_args=(-c core.longpaths=true --quiet --depth 1)
  if [ -n "$TAG_NAME" ]; then
    clone_args+=(--branch "$TAG_NAME")
  fi

  if ! git clone "${clone_args[@]}" https://github.com/CodeWebChat/CWC.git "$REPO_DIR"; then
    rm -rf "$REPO_DIR"
    git clone "${clone_args[@]}" https://github.com/CodeWebChat/CWC.git "$REPO_DIR" || return 1
  fi
}

install_extension() {
  local runner="$1"
  local target="$2"
  local vsix="$3"

  case "$runner" in
    flatpak)
      flatpak run --filesystem="$(dirname "$vsix"):ro" "$target" \
        --install-extension "$vsix" --force
      ;;
    *)
      local vsix_arg="$vsix"
      if is_wsl && is_wsl_windows_bin "$target" && command -v wslpath >/dev/null 2>&1; then
        vsix_arg="$(wslpath -w "$vsix")"
      fi
      "$target" --install-extension "$vsix_arg" --force
      ;;
  esac
}

i=$((choice-1))

editor_name="${AVAILABLE_EDITORS[$i]}"
editor_path="${EDITOR_PATHS[$i]}"
editor_runner="${EDITOR_RUNNERS[$i]}"
editor_scheme="${EDITOR_SCHEMES[$i]}"

REPO_DIR="$CWC_DIR/repository-${editor_scheme}"

is_update=false
if [ -d "$REPO_DIR/.git" ] && run_step "$msg_step_cloning" update_repo; then
  is_update=true
else
  rm -rf "$REPO_DIR"
  run_step "$msg_step_cloning" clone_repo
fi

cd "$REPO_DIR"

if ! run_step "$msg_step_deps" pnpm --filter gemini-coder --filter browser install; then
  echo -e "  \033[33m$msg_deps_retry\033[0m"
  cd "$CWC_DIR"
  rm -rf "$CWC_DIR"/repository*
  pnpm store prune >> "$TEMP_LOG" 2>&1 || true
  run_step "$msg_step_cloning" clone_repo
  cd "$REPO_DIR"
  run_step "$msg_step_deps" pnpm --filter gemini-coder --filter browser install
fi

build_extension() {
  pnpm --filter gemini-coder --filter browser build && \
  node -e "const fs = require('fs'); const version = JSON.parse(fs.readFileSync('apps/editor/package.json', 'utf8')).version; const manifestPath = 'apps/browser/out/manifest.json'; const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); manifest.version = version; fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');"
}

rm -f ./apps/editor/*.vsix
rm -rf ./apps/browser/out

run_step "$msg_step_build" build_extension

cd apps/editor

vsix_files=(*.vsix)
VSIX_FILE="$(pwd)/${vsix_files[0]}"

if [ ! -f "$VSIX_FILE" ]; then
  fail "$msg_vsix_error"
fi

if ! run_step "$msg_step_install $editor_name" install_extension "$editor_runner" "$editor_path" "$VSIX_FILE"; then
  fail "$msg_install_fail $editor_name."
else
  if [ "$is_update" = false ]; then
    echo "$msg_success $editor_name!"
  fi
fi

cd "$ORIGINAL_DIR" || cd /
