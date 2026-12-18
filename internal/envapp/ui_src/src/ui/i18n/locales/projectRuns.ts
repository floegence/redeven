import type { RedevenLocale } from '../localeMeta';

export const runText = {
  'en-US': {title:'Execution', received:'Acknowledged', incomplete:'Partial output', empty:'No output', blocked:'Blocked', finished:'Completed'},
  'zh-CN': {title:'执行记录', received:'已签收', incomplete:'输出不完整', empty:'暂无输出', blocked:'受阻', finished:'已完成'},
  'zh-TW': {title:'執行紀錄', received:'已簽收', incomplete:'輸出不完整', empty:'尚無輸出', blocked:'受阻', finished:'已完成'},
  'de-DE': {title:'Ausführung', received:'Empfang bestätigt', incomplete:'Unvollständige Ausgabe', empty:'Keine Ausgabe', blocked:'Blockiert', finished:'Abgeschlossen'},
  'es-ES': {title:'Ejecución', received:'Recibido', incomplete:'Salida parcial', empty:'Sin salida', blocked:'Bloqueado', finished:'Completado'},
  'fr-FR': {title:'Exécution', received:'Réception confirmée', incomplete:'Sortie partielle', empty:'Aucune sortie', blocked:'Bloqué', finished:'Terminé'},
  'ja-JP': {title:'実行履歴', received:'受領済み', incomplete:'出力は一部のみです', empty:'出力なし', blocked:'保留中', finished:'完了'},
  'ko-KR': {title:'실행 기록', received:'수신 확인됨', incomplete:'일부 출력만 표시됨', empty:'출력 없음', blocked:'진행 불가', finished:'완료'},
  'pt-BR': {title:'Execução', received:'Recebido', incomplete:'Saída parcial', empty:'Sem saída', blocked:'Bloqueado', finished:'Concluído'},
  'ru-RU': {title:'Выполнение', received:'Получение подтверждено', incomplete:'Неполный вывод', empty:'Нет вывода', blocked:'Заблокировано', finished:'Завершено'},
} satisfies Record<RedevenLocale, Record<'title' | 'received' | 'incomplete' | 'empty' | 'blocked' | 'finished', string>>;
