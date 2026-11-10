import type { RedevenLocale } from "../i18n";

export const automationFlowerMessages: Record<RedevenLocale, { welcome: string; placeholder: string }> = {
  "en-US": { welcome: "What would you like to automate?", placeholder: "Every morning, research the news and prepare a report…" },
  "zh-CN": { welcome: "你希望自动完成什么？", placeholder: "每天早上调研新闻，整理成一份日报……" },
  "zh-TW": { welcome: "你希望自動完成什麼？", placeholder: "每天早上研究新聞，整理成一份日報……" },
  "ja-JP": { welcome: "何を自動化しますか？", placeholder: "毎朝ニュースを調べて、レポートにまとめて…" },
  "ko-KR": { welcome: "무엇을 자동화할까요?", placeholder: "매일 아침 뉴스를 조사하고 보고서를 작성해 줘…" },
  "de-DE": { welcome: "Was möchtest du automatisieren?", placeholder: "Recherchiere jeden Morgen Nachrichten und erstelle einen Bericht…" },
  "fr-FR": { welcome: "Que souhaitez-vous automatiser ?", placeholder: "Chaque matin, analyse les actualités et prépare un rapport…" },
  "es-ES": { welcome: "¿Qué quieres automatizar?", placeholder: "Cada mañana, investiga las noticias y prepara un informe…" },
  "pt-BR": { welcome: "O que você quer automatizar?", placeholder: "Toda manhã, pesquise as notícias e prepare um relatório…" },
  "ru-RU": { welcome: "Что вы хотите автоматизировать?", placeholder: "Каждое утро изучай новости и готовь отчёт…" },
};
