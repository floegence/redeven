import type { RedevenLocale } from '../i18n';

export const modelIssueCopy: Record<RedevenLocale, {unsupported: string; select: string}> = {
  'en-US': {unsupported: 'Not supported by this model', select: 'Select a background model'},
  'zh-CN': {unsupported: '此模型不支持该推理等级', select: '选择可在后台运行的模型'},
  'zh-TW': {unsupported: '此模型不支援這個推理層級', select: '選擇可在背景執行的模型'},
  'ja-JP': {unsupported: 'このモデルでは使用できない推論レベルです', select: 'バックグラウンド用モデルを選択'},
  'ko-KR': {unsupported: '이 모델에서 지원하지 않는 추론 수준', select: '백그라운드 실행 모델 선택'},
  'de-DE': {unsupported: 'Von diesem Modell nicht unterstützt', select: 'Modell für Hintergrundaufgaben auswählen'},
  'fr-FR': {unsupported: 'Niveau non pris en charge par ce modèle', select: 'Choisir un modèle pour l’exécution en arrière-plan'},
  'es-ES': {unsupported: 'Este modelo no admite este nivel', select: 'Seleccionar un modelo para segundo plano'},
  'pt-BR': {unsupported: 'Nível não disponível neste modelo', select: 'Selecionar um modelo para execução em segundo plano'},
  'ru-RU': {unsupported: 'Модель не поддерживает этот уровень', select: 'Выбрать модель для фонового выполнения'},
};

export const canvasCopy: Record<RedevenLocale, {inherit: string; attach: string; presented: string}> = {
  'en-US': {inherit: 'Workflow default', attach: 'Attach file', presented: 'Presented by Flower'},
  'zh-CN': {inherit: '跟随流程', attach: '添加附件', presented: 'Flower 呈现的产物'},
  'zh-TW': {inherit: '沿用流程設定', attach: '加入附件', presented: 'Flower 展示的成果'},
  'ja-JP': {inherit: 'フローの設定を使用', attach: 'ファイルを添付', presented: 'Flower が提示した成果物'},
  'ko-KR': {inherit: '워크플로 기본값', attach: '파일 첨부', presented: 'Flower가 제시한 결과물'},
  'de-DE': {inherit: 'Workflow-Standard', attach: 'Datei anhängen', presented: 'Von Flower präsentiert'},
  'fr-FR': {inherit: 'Valeur du flux', attach: 'Joindre un fichier', presented: 'Présenté par Flower'},
  'es-ES': {inherit: 'Valor del flujo', attach: 'Adjuntar archivo', presented: 'Presentado por Flower'},
  'pt-BR': {inherit: 'Padrão do fluxo', attach: 'Anexar arquivo', presented: 'Apresentado pelo Flower'},
  'ru-RU': {inherit: 'Как в процессе', attach: 'Прикрепить файл', presented: 'Результаты от Flower'},
};
