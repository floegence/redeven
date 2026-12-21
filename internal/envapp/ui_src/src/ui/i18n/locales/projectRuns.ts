import type { RedevenLocale } from '../localeMeta';

export const runText = {
  'en-US': {
    details:'Run details', waiting:'Waiting for the first output', title:'Execution', received:'Acknowledged', incomplete:'Partial output', empty:'No output', blocked:'Blocked', finished:'Completed',
    history:'Run history', attempt:'Run {number}', latest:'Latest', raw:'Raw', commands:'Commands', assignment:'Assignment', item:'Work item',
  },
  'zh-CN': {
    details:'运行详情', waiting:'等待首次输出', title:'执行记录', received:'已签收', incomplete:'输出不完整', empty:'暂无输出', blocked:'受阻', finished:'已完成',
    history:'执行历史', attempt:'第 {number} 次执行', latest:'最新', raw:'原文', commands:'命令记录', assignment:'任务说明', item:'工作项',
  },
  'zh-TW': {
    details:'執行詳情', waiting:'等待首次輸出', title:'執行紀錄', received:'已簽收', incomplete:'輸出不完整', empty:'尚無輸出', blocked:'受阻', finished:'已完成',
    history:'執行歷程', attempt:'第 {number} 次執行', latest:'最新', raw:'原文', commands:'指令紀錄', assignment:'任務說明', item:'工作項目',
  },
  'de-DE': {
    details:'Ausführungsdetails', waiting:'Warten auf die erste Ausgabe', title:'Ausführung', received:'Empfang bestätigt', incomplete:'Unvollständige Ausgabe', empty:'Keine Ausgabe', blocked:'Blockiert', finished:'Abgeschlossen',
    history:'Ausführungsverlauf', attempt:'Lauf {number}', latest:'Aktuell', raw:'Rohtext', commands:'Befehle', assignment:'Auftrag', item:'Aufgabe',
  },
  'es-ES': {
    details:'Detalles de la ejecución', waiting:'Esperando la primera salida', title:'Ejecución', received:'Recibido', incomplete:'Salida parcial', empty:'Sin salida', blocked:'Bloqueado', finished:'Completado',
    history:'Historial de ejecuciones', attempt:'Ejecución {number}', latest:'Última', raw:'Texto original', commands:'Comandos', assignment:'Encargo', item:'Tarea',
  },
  'fr-FR': {
    details:'Détails de l’exécution', waiting:'En attente de la première sortie', title:'Exécution', received:'Réception confirmée', incomplete:'Sortie partielle', empty:'Aucune sortie', blocked:'Bloqué', finished:'Terminé',
    history:'Historique des exécutions', attempt:'Exécution {number}', latest:'Dernière', raw:'Texte brut', commands:'Commandes', assignment:'Consigne', item:'Tâche',
  },
  'ja-JP': {
    details:'実行の詳細', waiting:'最初の出力を待っています', title:'実行履歴', received:'受領済み', incomplete:'出力は一部のみです', empty:'出力なし', blocked:'保留中', finished:'完了',
    history:'実行履歴', attempt:'{number} 回目の実行', latest:'最新', raw:'原文', commands:'コマンド履歴', assignment:'作業指示', item:'作業項目',
  },
  'ko-KR': {
    details:'실행 세부 정보', waiting:'첫 출력을 기다리는 중', title:'실행 기록', received:'수신 확인됨', incomplete:'일부 출력만 표시됨', empty:'출력 없음', blocked:'진행 불가', finished:'완료',
    history:'실행 내역', attempt:'{number}번째 실행', latest:'최신', raw:'원문', commands:'명령 기록', assignment:'작업 지시', item:'작업 항목',
  },
  'pt-BR': {
    details:'Detalhes da execução', waiting:'Aguardando a primeira saída', title:'Execução', received:'Recebido', incomplete:'Saída parcial', empty:'Sem saída', blocked:'Bloqueado', finished:'Concluído',
    history:'Histórico de execuções', attempt:'Execução {number}', latest:'Mais recente', raw:'Texto original', commands:'Comandos', assignment:'Instruções', item:'Tarefa',
  },
  'ru-RU': {
    details:'Сведения о запуске', waiting:'Ожидание первого вывода', title:'Выполнение', received:'Получение подтверждено', incomplete:'Неполный вывод', empty:'Нет вывода', blocked:'Заблокировано', finished:'Завершено',
    history:'История запусков', attempt:'Запуск {number}', latest:'Последний', raw:'Исходный текст', commands:'Команды', assignment:'Поручение', item:'Задача',
  },
} satisfies Record<RedevenLocale, Record<'details' | 'waiting' | 'title' | 'received' | 'incomplete' | 'empty' | 'blocked' | 'finished' | 'history' | 'attempt' | 'latest' | 'raw' | 'commands' | 'assignment' | 'item', string>>;
