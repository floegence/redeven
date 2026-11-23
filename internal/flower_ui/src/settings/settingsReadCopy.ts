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

export function settingsReadCopy(locale: string) {
  const [failed, stale, retry, preferencesNotSaved] = labels[locale as keyof typeof labels] ?? labels['en-US'];
  return { failed, stale, retry, preferencesNotSaved };
}
