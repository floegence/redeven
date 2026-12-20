const catalog = {
  'en-US': [
    'Terminal sharing ended', 'Choose a terminal', 'Share a terminal for this retry only, or continue without sharing.',
    'The original terminal is in use. Choose another terminal or retry without sharing.',
    'The original terminal is no longer available. You can retry without sharing.', 'Current permissions do not allow terminal sharing.',
    'Original', 'View and type', 'View only', 'Share and retry', 'Retry without sharing',
  ],
  'zh-CN': [
    '终端共享已结束', '选择终端', '可以仅为本次重试重新共享终端，也可以不共享终端继续。',
    '原终端正在使用中。请选择其他终端，或不共享终端重试。', '原终端已不可用。你可以不共享终端重试。', '当前权限不允许共享终端。',
    '原终端', '可查看并输入', '仅查看', '共享并重试', '不共享终端重试',
  ],
  'zh-TW': [
    '終端機共享已結束', '選擇終端機', '可以只為這次重試重新共享終端機，也可以不共享終端機繼續。',
    '原本的終端機使用中。請選擇其他終端機，或在不共享的情況下重試。', '原本的終端機已無法使用。你可以不共享終端機重試。', '目前的權限不允許共享終端機。',
    '原終端機', '可檢視及輸入', '僅供檢視', '共享並重試', '不共享終端機重試',
  ],
  'de-DE': [
    'Terminalfreigabe beendet', 'Terminal auswählen', 'Gib ein Terminal nur für diesen Versuch frei oder fahre ohne Freigabe fort.',
    'Das ursprüngliche Terminal ist belegt. Wähle ein anderes oder fahre ohne Freigabe fort.', 'Das ursprüngliche Terminal ist nicht mehr verfügbar. Du kannst es ohne Freigabe erneut versuchen.', 'Die aktuellen Berechtigungen erlauben keine Terminalfreigabe.',
    'Ursprünglich', 'Lesen und Eingeben', 'Nur lesen', 'Freigeben und erneut versuchen', 'Ohne Freigabe erneut versuchen',
  ],
  'fr-FR': [
    'Partage du terminal terminé', 'Choisir un terminal', 'Partagez un terminal pour cette tentative uniquement ou continuez sans partage.',
    'Le terminal initial est occupé. Choisissez-en un autre ou réessayez sans partage.', 'Le terminal initial est indisponible. Vous pouvez réessayer sans partage.', 'Les autorisations actuelles ne permettent pas le partage du terminal.',
    'Initial', 'Lecture et saisie', 'Lecture seule', 'Partager et réessayer', 'Réessayer sans partage',
  ],
  'es-ES': [
    'Se dejó de compartir el terminal', 'Elegir terminal', 'Comparte un terminal solo para este intento o continúa sin compartirlo.',
    'El terminal original está ocupado. Elige otro o vuelve a intentarlo sin compartir.', 'El terminal original ya no está disponible. Puedes volver a intentarlo sin compartir.', 'Los permisos actuales no permiten compartir el terminal.',
    'Original', 'Ver y escribir', 'Solo lectura', 'Compartir y reintentar', 'Reintentar sin compartir',
  ],
  'ja-JP': [
    'ターミナルの共有が終了しました', 'ターミナルを選択', '今回の再試行に限りターミナルを共有するか、共有せずに続行できます。',
    '元のターミナルは使用中です。別のターミナルを選ぶか、共有せずに再試行してください。', '元のターミナルは利用できません。共有せずに再試行できます。', '現在の権限ではターミナルを共有できません。',
    '元のターミナル', '表示と入力', '表示のみ', '共有して再試行', '共有せずに再試行',
  ],
  'ko-KR': [
    '터미널 공유 종료', '터미널 선택', '이번 재시도에만 터미널을 공유하거나 공유 없이 계속할 수 있습니다.',
    '기존 터미널은 사용 중입니다. 다른 터미널을 선택하거나 공유 없이 다시 시도하세요.', '기존 터미널을 사용할 수 없습니다. 공유 없이 다시 시도할 수 있습니다.', '현재 권한으로는 터미널을 공유할 수 없습니다.',
    '기존 터미널', '보기 및 입력', '보기 전용', '공유하고 다시 시도', '공유 없이 다시 시도',
  ],
  'pt-BR': [
    'Compartilhamento do terminal encerrado', 'Escolher terminal', 'Compartilhe um terminal só nesta tentativa ou continue sem compartilhar.',
    'O terminal original está em uso. Escolha outro ou tente de novo sem compartilhar.', 'O terminal original não está mais disponível. Tente de novo sem compartilhar.', 'As permissões atuais não permitem compartilhar o terminal.',
    'Original', 'Ver e digitar', 'Somente leitura', 'Compartilhar e tentar de novo', 'Tentar sem compartilhar',
  ],
  'ru-RU': [
    'Доступ к терминалу завершён', 'Выбрать терминал', 'Откройте доступ к терминалу только для этой попытки или продолжите без доступа.',
    'Исходный терминал занят. Выберите другой или повторите без доступа.', 'Исходный терминал недоступен. Можно повторить без доступа.', 'Текущие права не позволяют открыть доступ к терминалу.',
    'Исходный', 'Просмотр и ввод', 'Только просмотр', 'Открыть доступ и повторить', 'Повторить без доступа',
  ],
} as const satisfies Record<string, readonly [string, string, string, string, string, string, string, string, string, string, string]>;

export function terminalRetryCopy(locale: string) {
  const [ended, choose, available, busy, unavailable, permission, original, input, view, share, without] = catalog[locale as keyof typeof catalog] ?? catalog['en-US'];
  return { ended, choose, available, busy, unavailable, permission, original, input, view, share, without };
}
