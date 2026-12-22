import type { RedevenLocale } from '../localeMeta';

export const runText = {
  'en-US': {
    more:'Show {count} more', collapse:'Show less',
    details:'Run details', waiting:'Waiting for the first output', title:'Execution', received:'Acknowledged', incomplete:'Partial output', empty:'No output', blocked:'Blocked', finished:'Completed',
    history:'Run history', attempt:'Run {number}', latest:'Latest', raw:'Raw', commands:'Commands', assignment:'Assignment', item:'Work item',
    activity:'Activity', jump:'Jump to latest', read:'Read', write:'Write', edit:'Edit', search:'Search', check:'Verify', running:'Running', unsure:'Unconfirmed', clipped:'Some details omitted', omitted:'Earlier steps omitted: {count}',
  },
  'zh-CN': {
    more:'再显示 {count} 项', collapse:'收起',
    details:'运行详情', waiting:'等待首次输出', title:'执行记录', received:'已签收', incomplete:'输出不完整', empty:'暂无输出', blocked:'受阻', finished:'已完成',
    history:'执行历史', attempt:'第 {number} 次执行', latest:'最新', raw:'原文', commands:'命令记录', assignment:'任务说明', item:'工作项',
    activity:'执行过程', jump:'回到最新进度', read:'读取', write:'写入', edit:'编辑', search:'搜索', check:'独立验证', running:'进行中', unsure:'未确认', clipped:'部分内容已省略', omitted:'已省略前 {count} 步',
  },
  'zh-TW': {
    more:'再顯示 {count} 項', collapse:'收合',
    details:'執行詳情', waiting:'等待首次輸出', title:'執行紀錄', received:'已簽收', incomplete:'輸出不完整', empty:'尚無輸出', blocked:'受阻', finished:'已完成',
    history:'執行歷程', attempt:'第 {number} 次執行', latest:'最新', raw:'原文', commands:'指令紀錄', assignment:'任務說明', item:'工作項目',
    activity:'執行過程', jump:'回到最新進度', read:'讀取', write:'寫入', edit:'編輯', search:'搜尋', check:'獨立驗證', running:'進行中', unsure:'未確認', clipped:'已省略部分內容', omitted:'已省略前 {count} 步',
  },
  'de-DE': {
    more:'{count} weitere anzeigen', collapse:'Weniger anzeigen',
    details:'Ausführungsdetails', waiting:'Warten auf die erste Ausgabe', title:'Ausführung', received:'Empfang bestätigt', incomplete:'Unvollständige Ausgabe', empty:'Keine Ausgabe', blocked:'Blockiert', finished:'Abgeschlossen',
    history:'Ausführungsverlauf', attempt:'Lauf {number}', latest:'Aktuell', raw:'Rohtext', commands:'Befehle', assignment:'Auftrag', item:'Aufgabe',
    activity:'Ablauf', jump:'Zum neuesten Schritt', read:'Lesen', write:'Schreiben', edit:'Bearbeiten', search:'Suchen', check:'Prüfen', running:'Läuft', unsure:'Unbestätigt', clipped:'Einige Details ausgelassen', omitted:'Frühere Schritte ausgelassen: {count}',
  },
  'es-ES': {
    more:'Mostrar {count} más', collapse:'Mostrar menos',
    details:'Detalles de la ejecución', waiting:'Esperando la primera salida', title:'Ejecución', received:'Recibido', incomplete:'Salida parcial', empty:'Sin salida', blocked:'Bloqueado', finished:'Completado',
    history:'Historial de ejecuciones', attempt:'Ejecución {number}', latest:'Última', raw:'Texto original', commands:'Comandos', assignment:'Encargo', item:'Tarea',
    activity:'Actividad', jump:'Ir al último paso', read:'Leer', write:'Escribir', edit:'Editar', search:'Buscar', check:'Verificar', running:'En curso', unsure:'Sin confirmar', clipped:'Se omitieron algunos detalles', omitted:'Pasos anteriores omitidos: {count}',
  },
  'fr-FR': {
    more:'Afficher {count} de plus', collapse:'Réduire',
    details:'Détails de l’exécution', waiting:'En attente de la première sortie', title:'Exécution', received:'Réception confirmée', incomplete:'Sortie partielle', empty:'Aucune sortie', blocked:'Bloqué', finished:'Terminé',
    history:'Historique des exécutions', attempt:'Exécution {number}', latest:'Dernière', raw:'Texte brut', commands:'Commandes', assignment:'Consigne', item:'Tâche',
    activity:'Activité', jump:'Dernière étape', read:'Lecture', write:'Écriture', edit:'Modification', search:'Recherche', check:'Vérification', running:'En cours', unsure:'Non confirmé', clipped:'Certains détails sont masqués', omitted:'Étapes précédentes omises : {count}',
  },
  'ja-JP': {
    more:'さらに {count} 件表示', collapse:'折りたたむ',
    details:'実行の詳細', waiting:'最初の出力を待っています', title:'実行履歴', received:'受領済み', incomplete:'出力は一部のみです', empty:'出力なし', blocked:'保留中', finished:'完了',
    history:'実行履歴', attempt:'{number} 回目の実行', latest:'最新', raw:'原文', commands:'コマンド履歴', assignment:'作業指示', item:'作業項目',
    activity:'実行の流れ', jump:'最新の進捗へ', read:'読み込み', write:'書き込み', edit:'編集', search:'検索', check:'個別検証', running:'実行中', unsure:'未確認', clipped:'一部の内容を省略しました', omitted:'先頭の {count} ステップを省略しました',
  },
  'ko-KR': {
    more:'{count}개 더 보기', collapse:'접기',
    details:'실행 세부 정보', waiting:'첫 출력을 기다리는 중', title:'실행 기록', received:'수신 확인됨', incomplete:'일부 출력만 표시됨', empty:'출력 없음', blocked:'진행 불가', finished:'완료',
    history:'실행 내역', attempt:'{number}번째 실행', latest:'최신', raw:'원문', commands:'명령 기록', assignment:'작업 지시', item:'작업 항목',
    activity:'실행 과정', jump:'최신 진행 상황으로', read:'읽기', write:'쓰기', edit:'편집', search:'검색', check:'독립 검증', running:'진행 중', unsure:'미확인', clipped:'일부 내용 생략됨', omitted:'이전 {count}단계 생략됨',
  },
  'pt-BR': {
    more:'Mostrar mais {count}', collapse:'Mostrar menos',
    details:'Detalhes da execução', waiting:'Aguardando a primeira saída', title:'Execução', received:'Recebido', incomplete:'Saída parcial', empty:'Sem saída', blocked:'Bloqueado', finished:'Concluído',
    history:'Histórico de execuções', attempt:'Execução {number}', latest:'Mais recente', raw:'Texto original', commands:'Comandos', assignment:'Instruções', item:'Tarefa',
    activity:'Atividade', jump:'Ir para a etapa mais recente', read:'Ler', write:'Gravar', edit:'Editar', search:'Pesquisar', check:'Verificar', running:'Em andamento', unsure:'Sem confirmação', clipped:'Alguns detalhes foram omitidos', omitted:'Etapas anteriores omitidas: {count}',
  },
  'ru-RU': {
    more:'Показать ещё {count}', collapse:'Свернуть',
    details:'Сведения о запуске', waiting:'Ожидание первого вывода', title:'Выполнение', received:'Получение подтверждено', incomplete:'Неполный вывод', empty:'Нет вывода', blocked:'Заблокировано', finished:'Завершено',
    history:'История запусков', attempt:'Запуск {number}', latest:'Последний', raw:'Исходный текст', commands:'Команды', assignment:'Поручение', item:'Задача',
    activity:'Ход выполнения', jump:'К последнему шагу', read:'Чтение', write:'Запись', edit:'Изменение', search:'Поиск', check:'Проверка', running:'Выполняется', unsure:'Не подтверждено', clipped:'Часть данных скрыта', omitted:'Пропущено предыдущих шагов: {count}',
  },
} satisfies Record<RedevenLocale, Record<'details' | 'waiting' | 'title' | 'received' | 'incomplete' | 'empty' | 'blocked' | 'finished' | 'history' | 'attempt' | 'latest' | 'raw' | 'commands' | 'assignment' | 'item' | 'more' | 'collapse' | 'activity' | 'jump' | 'read' | 'write' | 'edit' | 'search' | 'check' | 'running' | 'unsure' | 'clipped' | 'omitted', string>>;
