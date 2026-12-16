import { settingsNavigationLocale } from '../../../settings_ui/src/settingsNavigationLocale';

const labels = {
  'en-US': ['Could not load Flower settings.', 'Could not refresh Flower settings. Showing the last confirmed settings.', 'Retry loading', 'Could not save your conversation defaults.'],
  'zh-CN': ['无法加载 Flower 设置。', '未能刷新 Flower 设置，当前显示上次确认的设置。', '重新加载', '未能保存个人会话默认值。'],
  'zh-TW': ['無法載入 Flower 設定。', '無法更新 Flower 設定，目前顯示上次確認的設定。', '重新載入', '無法儲存個人對話預設值。'],
  'de-DE': ['Flower-Einstellungen konnten nicht geladen werden.', 'Aktualisierung fehlgeschlagen. Die zuletzt bestätigten Einstellungen werden angezeigt.', 'Erneut laden', 'Deine Gesprächsvorgaben konnten nicht gespeichert werden.'],
  'es-ES': ['No se ha podido cargar la configuración de Flower.', 'No se ha podido actualizar la configuración. Se muestra la última configuración confirmada.', 'Volver a cargar', 'No se han podido guardar tus preferencias de conversación.'],
  'fr-FR': ['Impossible de charger les paramètres de Flower.', 'Actualisation impossible. Les derniers paramètres confirmés sont affichés.', 'Recharger', 'Impossible d’enregistrer vos préférences de conversation.'],
  'ja-JP': ['Flower の設定を読み込めませんでした。', '設定を更新できませんでした。最後に確認した設定を表示しています。', '再読み込み', '個人の会話の既定値を保存できませんでした。'],
  'ko-KR': ['Flower 설정을 불러올 수 없습니다.', '설정을 새로 고치지 못했습니다. 마지막으로 확인한 설정을 표시합니다.', '다시 불러오기', '개인 대화 기본값을 저장하지 못했습니다.'],
  'pt-BR': ['Não foi possível carregar as configurações do Flower.', 'Não foi possível atualizar. As últimas configurações confirmadas estão sendo exibidas.', 'Recarregar', 'Não foi possível salvar suas preferências de conversa.'],
  'ru-RU': ['Не удалось загрузить настройки Flower.', 'Не удалось обновить настройки. Показаны последние подтверждённые значения.', 'Загрузить снова', 'Не удалось сохранить ваши настройки диалогов.'],
} as const;

const modelLabels = {
  'en-US': ["Environment models", "Only administrators can change these environment settings.", "Environment default", "Personal override", "Use environment default", "Removing this provider clears the environment’s default model.", "Revert"],
  'zh-CN': ["环境模型", "仅管理员可以更改这些环境设置。", "继承环境默认值", "个人设置", "恢复使用环境默认值", "移除后将清空环境默认模型。", "还原"],
  'zh-TW': ["環境模型", "只有管理員可以變更這些環境設定。", "沿用環境預設值", "個人設定", "恢復使用環境預設值", "移除後將清除環境預設模型。", "還原"],
  'de-DE': ["Umgebungsmodelle", "Nur Administratoren können diese Umgebungseinstellungen ändern.", "Umgebungsvorgabe", "Persönliche Auswahl", "Umgebungsvorgabe verwenden", "Beim Entfernen wird das Standardmodell der Umgebung gelöscht.", "Zurücksetzen"],
  'es-ES': ["Modelos del entorno", "Solo los administradores pueden cambiar estos ajustes del entorno.", "Valor del entorno", "Preferencia personal", "Usar el valor del entorno", "Si quitas este proveedor, el entorno quedará sin modelo predeterminado.", "Revertir"],
  'fr-FR': ["Modèles de l’environnement", "Seuls les administrateurs peuvent modifier ces réglages de l’environnement.", "Valeur de l’environnement", "Choix personnel", "Utiliser la valeur de l’environnement", "Le retrait de ce fournisseur effacera le modèle par défaut de l’environnement.", "Rétablir"],
  'ja-JP': ["環境のモデル", "この環境設定を変更できるのは管理者のみです。", "環境の既定値を継承", "個人設定", "環境の既定値に戻す", "削除すると環境の既定モデルが未設定になります。", "元に戻す"],
  'ko-KR': ["환경 모델", "관리자만 이 환경 설정을 변경할 수 있습니다.", "환경 기본값 사용 중", "개인 설정", "환경 기본값으로 복원", "삭제하면 환경 기본 모델 설정이 해제됩니다.", "되돌리기"],
  'pt-BR': ["Modelos do ambiente", "Somente administradores podem alterar estas configurações do ambiente.", "Padrão do ambiente", "Preferência pessoal", "Usar o padrão do ambiente", "A remoção deste provedor deixará o ambiente sem modelo padrão.", "Reverter"],
  'ru-RU': ["Модели среды", "Эти настройки среды могут менять только администраторы.", "По умолчанию для среды", "Личный выбор", "Вернуть настройки среды", "После удаления провайдера у среды не будет модели по умолчанию.", "Отменить изменения"],
} as const;

export function settingsReadCopy(locale: string) {
  const [failed, stale, retry, preferencesNotSaved] = labels[locale as keyof typeof labels] ?? labels['en-US'];
  const [environmentTitle, adminOnly, inherited, personal, restoreDefault, clearDefault, revert] = modelLabels[locale as keyof typeof modelLabels] ?? modelLabels['en-US'];
  const navigation = settingsNavigationLocale[locale as keyof typeof settingsNavigationLocale] ?? settingsNavigationLocale['en-US'];
  return { models: navigation.models, permissions: navigation.permissions, failed, stale, retry, preferencesNotSaved, environmentTitle, adminOnly, inherited, personal, restoreDefault, clearDefault, revert };
}
