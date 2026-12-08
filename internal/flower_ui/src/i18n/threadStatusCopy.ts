const catalog = {
  'en-US': ['Conversation status', 'Background commands', 'Stop this command?', 'Could not load status', 'Stop not confirmed', 'Load more subagents'],
  'zh-CN': ['会话状态', '后台命令', '停止这条命令？', '未能加载状态', '尚未确认命令已停止', '加载更多子代理'],
  'zh-TW': ['對話狀態', '背景指令', '停止這項指令？', '無法載入狀態', '尚未確認指令已停止', '載入更多子代理'],
  'de-DE': ['Unterhaltungsstatus', 'Hintergrundbefehle', 'Diesen Befehl stoppen?', 'Status konnte nicht geladen werden', 'Stopp nicht bestätigt', 'Weitere Unteragenten laden'],
  'fr-FR': ['État de la conversation', 'Commandes en arrière-plan', 'Arrêter cette commande ?', 'Impossible de charger l’état', 'Arrêt non confirmé', 'Charger plus de sous-agents'],
  'es-ES': ['Estado de la conversación', 'Comandos en segundo plano', '¿Detener este comando?', 'No se pudo cargar el estado', 'Detención sin confirmar', 'Cargar más subagentes'],
  'ja-JP': ['会話の状態', 'バックグラウンドコマンド', 'このコマンドを停止しますか？', '状態を読み込めませんでした', '停止を確認できませんでした', 'サブエージェントをさらに読み込む'],
  'ko-KR': ['대화 상태', '백그라운드 명령', '이 명령을 중지할까요?', '상태를 불러올 수 없습니다', '중지 여부를 확인하지 못했습니다', '하위 에이전트 더 불러오기'],
  'pt-BR': ['Estado da conversa', 'Comandos em segundo plano', 'Parar este comando?', 'Não foi possível carregar o estado', 'Parada não confirmada', 'Carregar mais subagentes'],
  'ru-RU': ['Состояние беседы', 'Фоновые команды', 'Остановить эту команду?', 'Не удалось загрузить состояние', 'Остановка не подтверждена', 'Загрузить ещё субагентов'],
} as const;

export function threadStatusCopy(locale: string) {
  const [title, commands, confirm, failed, unconfirmed, moreSubagents] = catalog[locale as keyof typeof catalog] ?? catalog['en-US'];
  return { title, commands, confirm, failed, unconfirmed, moreSubagents };
}
