const labels = {
  'en-US': ['Global rules', 'Personal to this environment. Sent to the model with your next message. Do not include secrets.', 'Save', 'Discard changes', 'Load current version', 'Current version'],
  'zh-CN': ['全局规则', '仅限你在此环境中使用。规则将随下一条消息发给模型，请勿填写密钥。', '保存', '放弃更改', '加载最新版本', '最新版本'],
  'zh-TW': ['全域規則', '僅供你在此環境中使用。規則將隨下一則訊息傳給模型，請勿填入金鑰。', '儲存', '捨棄變更', '載入最新版本', '最新版本'],
  'de-DE': ['Globale Regeln', 'Persönlich für diese Umgebung. Wird mit der nächsten Nachricht an das Modell gesendet. Keine Geheimnisse eintragen.', 'Speichern', 'Änderungen verwerfen', 'Aktuelle Version laden', 'Aktuelle Version'],
  'es-ES': ['Reglas globales', 'Personales para este entorno. Se envían al modelo con tu próximo mensaje. No incluyas secretos.', 'Guardar', 'Descartar cambios', 'Cargar versión actual', 'Versión actual'],
  'fr-FR': ['Règles globales', 'Personnelles à cet environnement. Envoyées au modèle avec votre prochain message. Ne saisissez aucun secret.', 'Enregistrer', 'Annuler les modifications', 'Charger la version actuelle', 'Version actuelle'],
  'ja-JP': ['グローバルルール', 'この環境の個人用設定です。次のメッセージとともにモデルに送信されます。秘密情報は入力しないでください。', '保存', '変更を破棄', '最新版を読み込む', '最新版'],
  'ko-KR': ['전역 규칙', '이 환경의 개인 설정입니다. 다음 메시지와 함께 모델에 전달되므로 비밀 정보를 입력하지 마세요.', '저장', '변경 사항 취소', '최신 버전 불러오기', '최신 버전'],
  'pt-BR': ['Regras globais', 'Pessoais para este ambiente. Enviadas ao modelo com sua próxima mensagem. Não inclua segredos.', 'Salvar', 'Descartar alterações', 'Carregar versão atual', 'Versão atual'],
  'ru-RU': ['Глобальные правила', 'Личные правила для этой среды. Отправляются модели со следующим сообщением. Не указывайте секреты.', 'Сохранить', 'Отменить изменения', 'Загрузить текущую версию', 'Текущая версия'],
} as const;

export function globalRulesCopy(locale: string) {
  const [title, description, save, discard, reload, current] = labels[locale as keyof typeof labels] ?? labels['en-US'];
  const statuses: Record<keyof typeof labels, readonly [string,string,string,string]> = {
    'en-US':['Rules for this message','Provided','Read required','Unreadable'], 'zh-CN':['本轮规则','已完整提供','待补读','不可读'], 'zh-TW':['本輪規則','已完整提供','待補讀','無法讀取'],
    'de-DE':['Regeln für diese Nachricht','Bereitgestellt','Lesen erforderlich','Nicht lesbar'], 'es-ES':['Reglas de este mensaje','Entregadas','Lectura pendiente','No se puede leer'],
    'fr-FR':['Règles de ce message','Fournies','Lecture requise','Illisible'], 'ja-JP':['このメッセージのルール','提供済み','読み取りが必要','読み取り不可'], 'ko-KR':['이 메시지의 규칙','제공됨','읽기 필요','읽을 수 없음'],
    'pt-BR':['Regras desta mensagem','Fornecidas','Leitura necessária','Não foi possível ler'], 'ru-RU':['Правила сообщения','Передано','Требуется чтение','Недоступно'],
  };
  const [turn,complete,pending,unreadable] = statuses[locale as keyof typeof labels] ?? statuses['en-US'];
  return { title, description, save, discard, reload, current, turn, complete, pending, unreadable };
}
