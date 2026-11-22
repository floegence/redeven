import type { RedevenLocale } from '../../../desktop/src/shared/i18n/localeMeta';
import { appearanceFailureReason, type AppearanceFailure } from '../../../desktop/src/shared/appearanceChoice';

const choiceErrors = {
  'en-US': {unavailable:'Runtime disconnected. Appearance was not changed.',changed:'Appearance changed. Check the current selection.',unconfirmed:'Could not confirm whether your choice was saved.'},
  'zh-CN': {unavailable:'Runtime 未连接，主题未更改。',changed:'外观设置已变化，请查看当前选择。',unconfirmed:'无法确认所选主题是否已保存。'},
  'zh-TW': {unavailable:'Runtime 未連線，佈景主題未變更。',changed:'外觀設定已變更，請確認目前的選項。',unconfirmed:'無法確認所選的佈景主題是否已儲存。'},
  'ja-JP': {unavailable:'Runtime が未接続のため、外観は変更されていません。',changed:'外観設定が変わりました。現在の選択を確認してください。',unconfirmed:'選択が保存されたか確認できませんでした。'},
  'ko-KR': {unavailable:'Runtime에 연결되지 않아 테마가 변경되지 않았습니다.',changed:'화면 설정이 변경되었습니다. 현재 선택을 확인하세요.',unconfirmed:'선택한 테마가 저장되었는지 확인할 수 없습니다.'},
  'de-DE': {unavailable:'Keine Verbindung zur Runtime. Die Darstellung wurde nicht geändert.',changed:'Die Darstellung hat sich geändert. Prüfen Sie die aktuelle Auswahl.',unconfirmed:'Es ist unklar, ob Ihre Auswahl gespeichert wurde.'},
  'fr-FR': {unavailable:'Runtime déconnecté. L’apparence n’a pas été modifiée.',changed:'L’apparence a changé. Vérifiez la sélection actuelle.',unconfirmed:'Impossible de confirmer l’enregistrement de votre choix.'},
  'es-ES': {unavailable:'Runtime desconectado. No se ha modificado la apariencia.',changed:'La apariencia ha cambiado. Comprueba la selección actual.',unconfirmed:'No se ha podido confirmar si se guardó la selección.'},
  'pt-BR': {unavailable:'Runtime desconectado. A aparência não foi alterada.',changed:'A aparência mudou. Confira a seleção atual.',unconfirmed:'Não foi possível confirmar se a seleção foi salva.'},
  'ru-RU': {unavailable:'Нет подключения к Runtime. Оформление не изменено.',changed:'Оформление изменилось. Проверьте текущий выбор.',unconfirmed:'Не удалось подтвердить сохранение выбранной темы.'},
} satisfies Record<RedevenLocale,Record<AppearanceFailure,string>>;

export function themeChoiceError(locale:RedevenLocale, error:unknown, fallback:string) {
  const reason = appearanceFailureReason(error);
  return reason ? choiceErrors[locale][reason] : fallback;
}

export const filePreviewLabels = {
  'en-US': ['File preview', 'Reading background', 'Body text', '## Field notes\n\nThe [trail](#trail) follows the river.\n\n> Pause at the old bridge.'],
  'zh-CN': ['文件预览', '阅读背景', '正文文字', '## 徒步笔记\n\n[小径](#trail)沿河延伸。\n\n> 在老桥旁歇一会儿。'],
  'zh-TW': ['檔案預覽', '閱讀背景', '內文文字', '## 健行筆記\n\n[步道](#trail)沿著河岸蜿蜒。\n\n> 在老橋旁稍作休息。'],
  'ja-JP': ['ファイルプレビュー', '閲覧時の背景', '本文の文字色', '## 散策の記録\n\n[小道](#trail)は川沿いに続く。\n\n> 古い橋のそばでひと休み。'],
  'ko-KR': ['파일 미리 보기', '읽기 배경', '본문 글자색', '## 산책 기록\n\n[오솔길](#trail)은 강을 따라 이어진다.\n\n> 오래된 다리 옆에서 잠시 쉬자.'],
  'de-DE': ['Dateivorschau', 'Lesehintergrund', 'Textfarbe', '## Wandernotizen\n\nDer [Pfad](#trail) folgt dem Fluss.\n\n> Eine Pause an der alten Brücke.'],
  'fr-FR': ['Aperçu du fichier', 'Fond de lecture', 'Texte courant', '## Carnet de balade\n\nLe [sentier](#trail) longe la rivière.\n\n> Halte au vieux pont.'],
  'es-ES': ['Vista previa del archivo', 'Fondo de lectura', 'Texto principal', '## Notas de campo\n\nEl [sendero](#trail) bordea el río.\n\n> Descanso junto al puente viejo.'],
  'pt-BR': ['Prévia do arquivo', 'Fundo de leitura', 'Texto principal', '## Diário de campo\n\nA [trilha](#trail) segue o rio.\n\n> Uma pausa perto da ponte velha.'],
  'ru-RU': ['Просмотр файла', 'Фон для чтения', 'Цвет текста', '## Путевые заметки\n\n[Тропа](#trail) идёт вдоль реки.\n\n> Привал у старого моста.'],
} as const satisfies Record<RedevenLocale, readonly [string, string, string, string]>;

export const themeRemovalLabels = {
  'en-US': { action: 'Remove theme', fallback: 'After removal: {name}', failed: 'Could not remove the theme.' },
  'zh-CN': { action: '移除主题', fallback: '移除后将使用「{name}」', failed: '未能移除主题。' },
  'zh-TW': { action: '移除佈景主題', fallback: '移除後將使用「{name}」', failed: '無法移除佈景主題。' },
  'ja-JP': { action: 'テーマを削除', fallback: '削除後のテーマ：{name}', failed: 'テーマを削除できませんでした。' },
  'ko-KR': { action: '테마 제거', fallback: '제거 후 사용할 테마: {name}', failed: '테마를 제거하지 못했습니다.' },
  'de-DE': { action: 'Design entfernen', fallback: 'Design nach dem Entfernen: {name}', failed: 'Das Design konnte nicht entfernt werden.' },
  'fr-FR': { action: 'Retirer le thème', fallback: 'Thème après le retrait : {name}', failed: 'Impossible de retirer le thème.' },
  'es-ES': { action: 'Quitar tema', fallback: 'Tema tras la eliminación: {name}', failed: 'No se pudo quitar el tema.' },
  'pt-BR': { action: 'Remover tema', fallback: 'Tema após a remoção: {name}', failed: 'Não foi possível remover o tema.' },
  'ru-RU': { action: 'Удалить тему', fallback: 'Тема после удаления: {name}', failed: 'Не удалось удалить тему.' },
} satisfies Record<RedevenLocale, { action: string; fallback: `${string}{name}${string}`; failed: string }>;

const keys = ['create','edit','import','export','generate','name','colors','advanced','save','cancel','invalid','failed','background','foreground','primary','card','sidebar','border','prompt'] as const;
const catalogs = {
  'en-US': ['New theme','Edit theme','Import theme','Export theme','Design with Flower','Theme name','Palette','Theme JSON','Save theme','Cancel','Invalid theme','Could not save theme','Background','Text','Primary','Surface','Sidebar','Border','Design a new theme and import it directly into this Redeven client.'],
  'zh-CN': ['新建主题','编辑主题','导入主题','导出主题','用 Flower 设计','主题名称','配色','主题 JSON','保存主题','取消','主题格式无效','未能保存主题','背景','文字','主色','面板','侧栏','边框','请设计一个新主题，并将它直接导入当前 Redeven。'],
  'zh-TW': ['新增佈景主題','編輯佈景主題','匯入佈景主題','匯出佈景主題','用 Flower 設計','佈景主題名稱','配色','佈景主題 JSON','儲存佈景主題','取消','佈景主題格式無效','無法儲存佈景主題','背景','文字','主色','面板','側邊欄','框線','請設計新的佈景主題，並直接匯入目前的 Redeven。'],
  'ja-JP': ['新しいテーマ','テーマを編集','テーマを読み込む','テーマを書き出す','Flower でデザイン','テーマ名','配色','テーマの JSON','テーマを保存','キャンセル','テーマの形式が無効です','テーマを保存できませんでした','背景','文字','メイン','パネル','サイドバー','枠線','新しいテーマをデザインし、この Redeven に直接インポートしてください。'],
  'ko-KR': ['새 테마','테마 편집','테마 가져오기','테마 내보내기','Flower로 디자인','테마 이름','색상 팔레트','테마 JSON','테마 저장','취소','잘못된 테마 형식','테마를 저장하지 못했습니다','배경','텍스트','강조색','패널','사이드바','테두리','새 테마를 디자인하고 지금 사용 중인 Redeven으로 바로 가져와 주세요.'],
  'de-DE': ['Neues Design','Design bearbeiten','Design importieren','Design exportieren','Mit Flower gestalten','Designname','Farbpalette','Design-JSON','Design speichern','Abbrechen','Ungültiges Design','Design konnte nicht gespeichert werden','Hintergrund','Text','Primärfarbe','Fläche','Seitenleiste','Rahmen','Entwirf ein neues Design und importiere es direkt in diesen Redeven-Client.'],
  'fr-FR': ['Nouveau thème','Modifier le thème','Importer un thème','Exporter le thème','Créer avec Flower','Nom du thème','Palette','JSON du thème','Enregistrer le thème','Annuler','Thème non valide','Impossible d’enregistrer le thème','Arrière-plan','Texte','Couleur principale','Surface','Barre latérale','Bordure','Crée un nouveau thème et importe-le directement dans ce client Redeven.'],
  'es-ES': ['Nuevo tema','Editar tema','Importar tema','Exportar tema','Diseñar con Flower','Nombre del tema','Paleta','JSON del tema','Guardar tema','Cancelar','Tema no válido','No se pudo guardar el tema','Fondo','Texto','Color principal','Superficie','Barra lateral','Borde','Diseña un tema nuevo e impórtalo directamente en este cliente de Redeven.'],
  'pt-BR': ['Novo tema','Editar tema','Importar tema','Exportar tema','Criar com Flower','Nome do tema','Paleta','JSON do tema','Salvar tema','Cancelar','Tema inválido','Não foi possível salvar o tema','Fundo','Texto','Cor principal','Superfície','Barra lateral','Borda','Crie um novo tema e importe-o diretamente neste cliente do Redeven.'],
  'ru-RU': ['Новая тема','Изменить тему','Импортировать тему','Экспортировать тему','Создать с Flower','Название темы','Палитра','JSON темы','Сохранить тему','Отмена','Недопустимый формат темы','Не удалось сохранить тему','Фон','Текст','Основной цвет','Панель','Боковая панель','Граница','Создай новую тему и импортируй её прямо в этот клиент Redeven.'],
} as const satisfies Record<RedevenLocale, readonly string[] & { length: typeof keys['length'] }>;

const fieldKeys = ['settings','search','palette','editor','syntax','terminal','parts','shadow','features','add','remove','up','down','undo','redo','compare','workbench','preview'] as const;
const fields = {
  'en-US': ['All settings','Search fields','Named colors','Editor','Syntax rules','Terminal','Product colors','Window shadow','Appearance features','Add','Remove','Move up','Move down','Undo','Redo','Compare original','Workbench','Preview'],
  'zh-CN': ['全部设置','搜索字段','命名颜色','编辑器','语法规则','终端','产品配色','窗口阴影','外观特性','添加','移除','上移','下移','撤销','重做','对比原稿','Workbench','预览'],
  'zh-TW': ['所有設定','搜尋欄位','命名色彩','編輯器','語法規則','終端機','產品配色','視窗陰影','外觀特性','新增','移除','上移','下移','復原','重做','對照原稿','Workbench','預覽'],
  'ja-JP': ['すべての設定','項目を検索','名前付きの色','エディター','構文ルール','ターミナル','製品の配色','ウィンドウの影','外観オプション','追加','削除','上へ','下へ','元に戻す','やり直す','元の配色と比較','Workbench','プレビュー'],
  'ko-KR': ['전체 설정','항목 검색','이름이 있는 색상','편집기','구문 규칙','터미널','제품 색상','창 그림자','모양 옵션','추가','제거','위로','아래로','실행 취소','다시 실행','원본과 비교','Workbench','미리 보기'],
  'de-DE': ['Alle Einstellungen','Felder suchen','Benannte Farben','Editor','Syntaxregeln','Terminal','Produktfarben','Fensterschatten','Darstellungsmerkmale','Hinzufügen','Entfernen','Nach oben','Nach unten','Rückgängig','Wiederholen','Original vergleichen','Workbench','Vorschau'],
  'fr-FR': ['Tous les réglages','Rechercher un champ','Couleurs nommées','Éditeur','Règles de syntaxe','Terminal','Couleurs du produit','Ombre de fenêtre','Options d’apparence','Ajouter','Retirer','Monter','Descendre','Annuler la modification','Rétablir','Comparer à l’original','Workbench','Aperçu'],
  'es-ES': ['Todos los ajustes','Buscar campos','Colores con nombre','Editor','Reglas de sintaxis','Terminal','Colores del producto','Sombra de ventana','Opciones de apariencia','Añadir','Quitar','Subir','Bajar','Deshacer','Rehacer','Comparar con el original','Workbench','Vista previa'],
  'pt-BR': ['Todas as configurações','Pesquisar campos','Cores nomeadas','Editor','Regras de sintaxe','Terminal','Cores do produto','Sombra da janela','Opções de aparência','Adicionar','Remover','Mover para cima','Mover para baixo','Desfazer','Refazer','Comparar com o original','Workbench','Prévia'],
  'ru-RU': ['Все настройки','Найти поле','Именованные цвета','Редактор','Правила синтаксиса','Терминал','Цвета продукта','Тень окна','Параметры оформления','Добавить','Удалить','Выше','Ниже','Отменить изменение','Повторить','Сравнить с оригиналом','Workbench','Предпросмотр'],
} as const satisfies Record<RedevenLocale, readonly string[] & {length:typeof fieldKeys['length']}>;
const creation = {
  'en-US': ['Start blank','Light','Dark'], 'zh-CN': ['从空白开始','浅色','深色'], 'zh-TW': ['從空白開始','淺色','深色'],
  'ja-JP': ['白紙から作成','ライト','ダーク'], 'ko-KR': ['빈 테마로 시작','라이트','다크'], 'de-DE': ['Leer beginnen','Hell','Dunkel'],
  'fr-FR': ['Partir de zéro','Clair','Sombre'], 'es-ES': ['Empezar desde cero','Claro','Oscuro'], 'pt-BR': ['Começar do zero','Claro','Escuro'], 'ru-RU': ['Начать с нуля','Светлая','Тёмная'],
} as const satisfies Record<RedevenLocale, readonly [string,string,string]>;
const attachmentLabel = {
  'en-US': 'Theme files', 'zh-CN': '主题文件', 'zh-TW': '佈景主題檔案', 'ja-JP': 'テーマファイル', 'ko-KR': '테마 파일',
  'de-DE': 'Designdateien', 'fr-FR': 'Fichiers du thème', 'es-ES': 'Archivos del tema', 'pt-BR': 'Arquivos do tema', 'ru-RU': 'Файлы темы',
} satisfies Record<RedevenLocale, string>;
const terminalPrompt = {
  'en-US':'Design a new terminal theme and import it directly into this Redeven client.', 'zh-CN':'请设计一个新的终端主题，并将它直接导入当前 Redeven。', 'zh-TW':'請設計新的終端機佈景主題，並直接匯入目前的 Redeven。',
  'ja-JP':'新しいターミナルテーマをデザインし、この Redeven に直接インポートしてください。', 'ko-KR':'새 터미널 테마를 디자인하고 지금 사용 중인 Redeven으로 바로 가져와 주세요.', 'de-DE':'Entwirf ein neues Terminaldesign und importiere es direkt in diesen Redeven-Client.',
  'fr-FR':'Crée un nouveau thème de terminal et importe-le directement dans ce client Redeven.', 'es-ES':'Diseña un tema de terminal nuevo e impórtalo directamente en este cliente de Redeven.', 'pt-BR':'Crie um novo tema de terminal e importe-o diretamente neste cliente do Redeven.', 'ru-RU':'Создай новую тему терминала и импортируй её прямо в этот клиент Redeven.',
} satisfies Record<RedevenLocale, string>;
const imported = {'en-US':'Theme imported','zh-CN':'主题已导入','zh-TW':'已匯入佈景主題','ja-JP':'テーマを読み込みました','ko-KR':'테마를 가져왔습니다','de-DE':'Design importiert','fr-FR':'Thème importé','es-ES':'Tema importado','pt-BR':'Tema importado','ru-RU':'Тема импортирована'} satisfies Record<RedevenLocale, string>;
const guideTitle = {
  'en-US': 'Theme format and delivery guide', 'zh-CN': '主题格式与交付指南', 'zh-TW': '佈景主題格式與交付指南',
  'ja-JP': 'テーマの形式と受け渡しガイド', 'ko-KR': '테마 형식 및 전달 가이드', 'de-DE': 'Leitfaden zu Designformat und Übergabe',
  'fr-FR': 'Guide de format et de livraison des thèmes', 'es-ES': 'Guía de formato y entrega de temas', 'pt-BR': 'Guia de formato e entrega de temas', 'ru-RU': 'Руководство по формату и передаче тем',
} satisfies Record<RedevenLocale, string>;
export function themeStudioLabel(locale: RedevenLocale, key: typeof keys[number] | typeof fieldKeys[number] | 'blank' | 'light' | 'dark' | 'attached' | 'terminalPrompt' | 'imported' | 'guide'): string {
  if (key === 'guide') return guideTitle[locale];
  if (key === 'imported') return imported[locale];
  if (key === 'terminalPrompt') return terminalPrompt[locale];
  if (key === 'attached') return attachmentLabel[locale];
  if (key === 'blank' || key === 'light' || key === 'dark') return creation[locale][key === 'blank' ? 0 : key === 'light' ? 1 : 2];
  const index = fieldKeys.indexOf(key as typeof fieldKeys[number]);
  return index >= 0 ? fields[locale][index] : catalogs[locale][keys.indexOf(key as typeof keys[number])];
}
