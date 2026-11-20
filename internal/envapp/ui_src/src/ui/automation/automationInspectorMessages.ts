import type { RedevenLocale } from '../i18n';

type Key = 'add' | 'remove' | 'empty' | 'method' | 'flower' | 'toolHint' | 'format' | 'auto' | 'text' | 'record' | 'list' | 'custom' | 'field' | 'addField';

export const inspectorCopy: Record<RedevenLocale, Record<Key, string>> = {
  'en-US': {
    add: 'Add prerequisite', remove: 'Remove prerequisite', empty: 'No prerequisites available to add', method: 'Execution method', flower: 'Follow instructions with Flower', toolHint: 'Runs the selected tool once with these arguments.', format: 'Result format', auto: 'Automatic', text: 'Plain text', record: 'Record with named fields', list: 'List of items', custom: 'Custom schema', field: 'Required field name', addField: 'Add required field',
  },
  'zh-CN': {
    add: '添加前置步骤', remove: '移除前置步骤', empty: '没有可添加的前置步骤', method: '执行方式', flower: '由 Flower 按指令执行', toolHint: '使用以下参数调用一次所选工具。', format: '返回结果格式', auto: '自动选择', text: '一段文本', record: '包含指定字段的记录', list: '列表', custom: '自定义格式', field: '必填字段名', addField: '添加必填字段',
  },
  'zh-TW': {
    add: '新增前置步驟', remove: '移除前置步驟', empty: '沒有可新增的前置步驟', method: '執行方式', flower: '由 Flower 依指示執行', toolHint: '使用以下參數呼叫所選工具一次。', format: '回傳結果格式', auto: '自動選擇', text: '一段文字', record: '含指定欄位的紀錄', list: '清單', custom: '自訂格式', field: '必填欄位名稱', addField: '新增必填欄位',
  },
  'ja-JP': {
    add: '先行ステップを追加', remove: '先行ステップを削除', empty: '追加できる先行ステップはありません', method: '実行方法', flower: 'Flower が指示に従って実行', toolHint: '指定した引数で選択したツールを一度だけ実行します。', format: '結果の形式', auto: '自動', text: 'テキスト', record: '名前付きフィールドのレコード', list: '項目のリスト', custom: 'カスタムスキーマ', field: '必須フィールド名', addField: '必須フィールドを追加',
  },
  'ko-KR': {
    add: '선행 단계 추가', remove: '선행 단계 제거', empty: '추가할 수 있는 선행 단계가 없습니다', method: '실행 방식', flower: 'Flower가 지시대로 실행', toolHint: '아래 인수로 선택한 도구를 한 번 실행합니다.', format: '결과 형식', auto: '자동', text: '일반 텍스트', record: '이름이 있는 필드로 구성된 레코드', list: '항목 목록', custom: '사용자 지정 스키마', field: '필수 필드 이름', addField: '필수 필드 추가',
  },
  'de-DE': {
    add: 'Vorgänger hinzufügen', remove: 'Vorgänger entfernen', empty: 'Keine weiteren Vorgänger verfügbar', method: 'Ausführung', flower: 'Flower folgt den Anweisungen', toolHint: 'Das gewählte Werkzeug wird einmal mit diesen Argumenten ausgeführt.', format: 'Ergebnisformat', auto: 'Automatisch', text: 'Klartext', record: 'Datensatz mit benannten Feldern', list: 'Liste', custom: 'Eigenes Schema', field: 'Name des Pflichtfelds', addField: 'Pflichtfeld hinzufügen',
  },
  'fr-FR': {
    add: 'Ajouter un prérequis', remove: 'Retirer le prérequis', empty: 'Aucun prérequis à ajouter', method: 'Mode d’exécution', flower: 'Flower suit les instructions', toolHint: 'L’outil sélectionné est exécuté une fois avec ces arguments.', format: 'Format du résultat', auto: 'Automatique', text: 'Texte brut', record: 'Fiche avec champs nommés', list: 'Liste d’éléments', custom: 'Schéma personnalisé', field: 'Nom du champ obligatoire', addField: 'Ajouter un champ obligatoire',
  },
  'es-ES': {
    add: 'Añadir requisito previo', remove: 'Quitar requisito previo', empty: 'No hay requisitos previos que añadir', method: 'Método de ejecución', flower: 'Flower sigue las instrucciones', toolHint: 'Se ejecuta la herramienta seleccionada una vez con estos argumentos.', format: 'Formato del resultado', auto: 'Automático', text: 'Texto sin formato', record: 'Registro con campos definidos', list: 'Lista de elementos', custom: 'Esquema personalizado', field: 'Nombre del campo obligatorio', addField: 'Añadir campo obligatorio',
  },
  'pt-BR': {
    add: 'Adicionar pré-requisito', remove: 'Remover pré-requisito', empty: 'Nenhum pré-requisito disponível para adicionar', method: 'Modo de execução', flower: 'Flower segue as instruções', toolHint: 'A ferramenta selecionada é executada uma vez com estes argumentos.', format: 'Formato do resultado', auto: 'Automático', text: 'Texto simples', record: 'Registro com campos nomeados', list: 'Lista de itens', custom: 'Esquema personalizado', field: 'Nome do campo obrigatório', addField: 'Adicionar campo obrigatório',
  },
  'ru-RU': {
    add: 'Добавить предшествующий шаг', remove: 'Убрать предшествующий шаг', empty: 'Нет доступных предшествующих шагов', method: 'Способ выполнения', flower: 'Flower следует инструкциям', toolHint: 'Выбранный инструмент будет вызван один раз с этими аргументами.', format: 'Формат результата', auto: 'Автоматически', text: 'Обычный текст', record: 'Запись с именованными полями', list: 'Список элементов', custom: 'Своя схема', field: 'Имя обязательного поля', addField: 'Добавить обязательное поле',
  },
};
