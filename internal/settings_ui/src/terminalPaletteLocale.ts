import type { RedevenLocale } from '../../../desktop/src/shared/i18n/localeMeta';

const keys = ['surface','ansi','bright','background','foreground','cursor','cursorAccent','selectionBackground','selectionForeground','black','red','green','yellow','blue','magenta','cyan','white'] as const;
const labels = {
  'en-US': ['Surface','ANSI','Bright ANSI','Background','Text','Cursor','Cursor text','Selection','Selected text','Black','Red','Green','Yellow','Blue','Magenta','Cyan','White'],
  'zh-CN': ['基础配色','标准 ANSI','高亮 ANSI','背景','文字','光标','光标文字','选区','选区文字','黑色','红色','绿色','黄色','蓝色','品红','青色','白色'],
  'zh-TW': ['基礎配色','標準 ANSI','高亮度 ANSI','背景','文字','游標','游標文字','選取範圍','選取文字','黑色','紅色','綠色','黃色','藍色','洋紅','青色','白色'],
  'ja-JP': ['基本色','標準 ANSI','高輝度 ANSI','背景','文字','カーソル','カーソル上の文字','選択範囲','選択文字','黒','赤','緑','黄','青','マゼンタ','シアン','白'],
  'ko-KR': ['기본 색상','표준 ANSI','밝은 ANSI','배경','텍스트','커서','커서 텍스트','선택 영역','선택 텍스트','검정','빨강','초록','노랑','파랑','자홍','청록','하양'],
  'de-DE': ['Grundfarben','ANSI','Helles ANSI','Hintergrund','Text','Cursor','Cursortext','Auswahl','Auswahltext','Schwarz','Rot','Grün','Gelb','Blau','Magenta','Cyan','Weiß'],
  'fr-FR': ['Couleurs de base','ANSI','ANSI vif','Arrière-plan','Texte','Curseur','Texte du curseur','Sélection','Texte sélectionné','Noir','Rouge','Vert','Jaune','Bleu','Magenta','Cyan','Blanc'],
  'es-ES': ['Colores base','ANSI','ANSI brillante','Fondo','Texto','Cursor','Texto del cursor','Selección','Texto seleccionado','Negro','Rojo','Verde','Amarillo','Azul','Magenta','Cian','Blanco'],
  'pt-BR': ['Cores básicas','ANSI','ANSI brilhante','Fundo','Texto','Cursor','Texto do cursor','Seleção','Texto selecionado','Preto','Vermelho','Verde','Amarelo','Azul','Magenta','Ciano','Branco'],
  'ru-RU': ['Основные цвета','ANSI','Яркие ANSI','Фон','Текст','Курсор','Текст под курсором','Выделение','Выделенный текст','Чёрный','Красный','Зелёный','Жёлтый','Синий','Пурпурный','Голубой','Белый'],
} satisfies Record<RedevenLocale, readonly string[] & {length:typeof keys['length']}>;

export const terminalPaletteLabel = (locale: RedevenLocale, role: string) => labels[locale][keys.indexOf(role.replace(/^bright([A-Z])/, (_, first: string) => first.toLowerCase()) as typeof keys[number])];
