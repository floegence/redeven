import type { RedevenLocale } from '../i18n';
import type { TemplateID } from './automationCreationMessages';

import { scenarios } from './automationScenarioMessages';

type StudioCopy = {
  exportFolder: string;
  freeDraft: string;
  retained: string; extensions: string;
  library: string; manual: string; daily: string; interval: string; serial: string; parallel: string;
  source: string; file: string; output: string; chooseFile: string; chooseDirectory: string;
  recipes: Record<TemplateID, readonly [title: string, outcome: string, body: string]>;
};

export const automationStudioMessages: Record<RedevenLocale, StudioCopy> = {
  'en-US': {
    exportFolder: 'Export folder (optional)',
    retained: 'Previous template drafts', extensions: 'Workflow extensions',
    freeDraft: 'My draft',
    library: 'Template library', manual: 'Manual start', daily: 'Daily at {time}', interval: 'Every {n} minutes', serial: 'Sequential', parallel: 'Parallel, up to {n} at a time', source: 'Project directory', file: 'Reference document', output: 'Run artifacts', chooseFile: 'Choose file', chooseDirectory: 'Choose directory',
    recipes: scenarios['en-US'],
  },
  'zh-CN': {
    exportFolder: '导出文件夹（可选）',
    retained: '以前的模板草稿', extensions: '当前流程的扩展',
    freeDraft: '我的草稿',
    library: '模板目录', manual: '手动启动', daily: '每天 {time}', interval: '每 {n} 分钟', serial: '串行处理', parallel: '并行处理，最多同时 {n} 项', source: '项目目录', file: '参考文档', output: '本次运行的产物目录', chooseFile: '选择文件', chooseDirectory: '选择目录',
    recipes: scenarios['zh-CN'],
  },
  'zh-TW': {
    exportFolder: '匯出資料夾（選填）',
    retained: '先前的範本草稿', extensions: '目前流程的擴充功能',
    freeDraft: '我的草稿',
    library: '範本目錄', manual: '手動啟動', daily: '每天 {time}', interval: '每 {n} 分鐘', serial: '依序處理', parallel: '平行處理，最多同時 {n} 項', source: '專案目錄', file: '參考文件', output: '本次執行的產出目錄', chooseFile: '選擇檔案', chooseDirectory: '選擇目錄',
    recipes: scenarios['zh-TW'],
  },
  'ja-JP': {
    exportFolder: '書き出し先（任意）',
    retained: '以前のテンプレートの下書き', extensions: 'このフローの拡張機能',
    freeDraft: '自分の下書き',
    library: 'テンプレート一覧', manual: '手動開始', daily: '毎日 {time}', interval: '{n} 分ごと', serial: '順次処理', parallel: '最大 {n} 件を並列処理', source: 'プロジェクトフォルダー', file: '参照文書', output: '実行結果のフォルダー', chooseFile: 'ファイルを選択', chooseDirectory: 'フォルダーを選択',
    recipes: scenarios['ja-JP'],
  },
  'ko-KR': {
    exportFolder: '내보낼 폴더(선택 사항)',
    retained: '이전 템플릿 초안', extensions: '이 흐름의 확장 기능',
    freeDraft: '내 초안',
    library: '템플릿 목록', manual: '수동 시작', daily: '매일 {time}', interval: '{n}분마다', serial: '순차 처리', parallel: '최대 {n}개 병렬 처리', source: '프로젝트 폴더', file: '참고 문서', output: '실행 결과 폴더', chooseFile: '파일 선택', chooseDirectory: '폴더 선택',
    recipes: scenarios['ko-KR'],
  },
  'fr-FR': {
    exportFolder: 'Dossier d’exportation (facultatif)',
    retained: 'Anciens brouillons de modèles', extensions: 'Extensions du flux',
    freeDraft: 'Mon brouillon',
    library: 'Bibliothèque de modèles', manual: 'Démarrage manuel', daily: 'Chaque jour à {time}', interval: 'Toutes les {n} minutes', serial: 'En série', parallel: 'En parallèle, jusqu’à {n} à la fois', source: 'Dossier du projet', file: 'Document de référence', output: 'Dossier des résultats', chooseFile: 'Choisir un fichier', chooseDirectory: 'Choisir un dossier',
    recipes: scenarios['fr-FR'],
  },
  'de-DE': {
    exportFolder: 'Exportordner (optional)',
    retained: 'Frühere Vorlagenentwürfe', extensions: 'Erweiterungen dieses Ablaufs',
    freeDraft: 'Mein Entwurf',
    library: 'Vorlagenbibliothek', manual: 'Manueller Start', daily: 'Täglich um {time}', interval: 'Alle {n} Minuten', serial: 'Nacheinander', parallel: 'Parallel, höchstens {n} gleichzeitig', source: 'Projektordner', file: 'Referenzdokument', output: 'Ergebnisordner des Laufs', chooseFile: 'Datei auswählen', chooseDirectory: 'Ordner auswählen',
    recipes: scenarios['de-DE'],
  },
  'es-ES': {
    exportFolder: 'Carpeta de exportación (opcional)',
    retained: 'Borradores de plantillas anteriores', extensions: 'Extensiones de este flujo',
    freeDraft: 'Mi borrador',
    library: 'Biblioteca de plantillas', manual: 'Inicio manual', daily: 'Cada día a las {time}', interval: 'Cada {n} minutos', serial: 'En serie', parallel: 'En paralelo, hasta {n} a la vez', source: 'Carpeta del proyecto', file: 'Documento de referencia', output: 'Carpeta de resultados', chooseFile: 'Elegir archivo', chooseDirectory: 'Elegir carpeta',
    recipes: scenarios['es-ES'],
  },
  'pt-BR': {
    exportFolder: 'Pasta de exportação (opcional)',
    retained: 'Rascunhos de modelos anteriores', extensions: 'Extensões deste fluxo',
    freeDraft: 'Meu rascunho',
    library: 'Biblioteca de modelos', manual: 'Início manual', daily: 'Diariamente às {time}', interval: 'A cada {n} minutos', serial: 'Em sequência', parallel: 'Em paralelo, até {n} por vez', source: 'Pasta do projeto', file: 'Documento de referência', output: 'Pasta de resultados da execução', chooseFile: 'Escolher arquivo', chooseDirectory: 'Escolher pasta',
    recipes: scenarios['pt-BR'],
  },
  'ru-RU': {
    exportFolder: 'Папка экспорта (необязательно)',
    retained: 'Черновики прежних шаблонов', extensions: 'Расширения этого процесса',
    freeDraft: 'Мой черновик',
    library: 'Библиотека шаблонов', manual: 'Ручной запуск', daily: 'Ежедневно в {time}', interval: 'Интервал в минутах: {n}', serial: 'Последовательно', parallel: 'Параллельно, до {n} одновременно', source: 'Папка проекта', file: 'Справочный документ', output: 'Папка результатов запуска', chooseFile: 'Выбрать файл', chooseDirectory: 'Выбрать папку',
    recipes: scenarios['ru-RU'],
  },
};
