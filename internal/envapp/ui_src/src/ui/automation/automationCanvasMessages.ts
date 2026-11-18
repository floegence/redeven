import type { RedevenLocale } from '../i18n';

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
