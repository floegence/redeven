const catalog = {
  'en-US': ['Conversation status', 'Background commands', 'File changes', 'References', 'No activity on this page', 'Earlier activity', 'Stop this command?', 'Could not load status', 'Stop not confirmed'],
  'zh-CN': ['会话状态', '后台命令', '文件变更', '引用', '这一页没有相关活动', '较早的活动', '停止这条命令？', '未能加载状态', '尚未确认命令已停止'],
  'zh-TW': ['對話狀態', '背景指令', '檔案變更', '引用', '此頁沒有相關活動', '較早的活動', '停止這項指令？', '無法載入狀態', '尚未確認指令已停止'],
  'de-DE': ['Unterhaltungsstatus', 'Hintergrundbefehle', 'Dateiänderungen', 'Referenzen', 'Keine Aktivität auf dieser Seite', 'Ältere Aktivitäten', 'Diesen Befehl stoppen?', 'Status konnte nicht geladen werden', 'Stopp nicht bestätigt'],
  'fr-FR': ['État de la conversation', 'Commandes en arrière-plan', 'Fichiers modifiés', 'Références', 'Aucune activité sur cette page', 'Activité antérieure', 'Arrêter cette commande ?', 'Impossible de charger l’état', 'Arrêt non confirmé'],
  'es-ES': ['Estado de la conversación', 'Comandos en segundo plano', 'Cambios en archivos', 'Referencias', 'Sin actividad en esta página', 'Actividad anterior', '¿Detener este comando?', 'No se pudo cargar el estado', 'Detención sin confirmar'],
  'ja-JP': ['会話の状態', 'バックグラウンドコマンド', 'ファイルの変更', '参照', 'このページに該当する活動はありません', '以前の活動', 'このコマンドを停止しますか？', '状態を読み込めませんでした', '停止を確認できませんでした'],
  'ko-KR': ['대화 상태', '백그라운드 명령', '파일 변경', '참조', '이 페이지에 관련 활동이 없습니다', '이전 활동', '이 명령을 중지할까요?', '상태를 불러올 수 없습니다', '중지 여부를 확인하지 못했습니다'],
  'pt-BR': ['Estado da conversa', 'Comandos em segundo plano', 'Alterações em arquivos', 'Referências', 'Nenhuma atividade nesta página', 'Atividade anterior', 'Parar este comando?', 'Não foi possível carregar o estado', 'Parada não confirmada'],
  'ru-RU': ['Состояние беседы', 'Фоновые команды', 'Изменения файлов', 'Ссылки', 'На этой странице нет действий', 'Предыдущие действия', 'Остановить эту команду?', 'Не удалось загрузить состояние', 'Остановка не подтверждена'],
} as const;

export function threadStatusCopy(locale: string) {
  const [title, commands, changes, references, empty, earlier, confirm, failed, unconfirmed] = catalog[locale as keyof typeof catalog] ?? catalog['en-US'];
  return { title, commands, changes, references, empty, earlier, confirm, failed, unconfirmed };
}
