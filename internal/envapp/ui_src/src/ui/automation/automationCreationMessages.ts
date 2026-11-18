import type { RedevenLocale } from '../i18n';

export const templateIDs = ['research', 'meeting', 'invoices', 'quotes', 'release', 'pricing', 'support', 'project'] as const;
export type TemplateID = typeof templateIDs[number];
type Copy = {
  guided: string; guidedHint: string; guidedPrompt: string;
};
export const automationCreationMessages: Record<RedevenLocale, Copy> = {
  'en-US': {
    guided: 'Design with Flower', guidedHint: 'Answer a few questions to shape your workflow.',
    guidedPrompt: 'Start by asking what I want to accomplish. Ask one question at a time, with useful choices or room for my own answer. Once you have what you need, build my workflow draft.',
  },
  'zh-CN': {
    guided: '与 Flower 对话', guidedHint: '让 Flower 提问，一起明确流程怎么做。',
    guidedPrompt: '请先问我想自动完成什么。每次问一个问题，给我几个合适的选项，也允许我自己填写。需求明确后，请帮我创建流程草稿。',
  },
  'zh-TW': {
    guided: '與 Flower 對話', guidedHint: '透過 Flower 的提問，一起釐清流程。',
    guidedPrompt: '請先問我想自動完成什麼。每次問一個問題，提供合適的選項，也讓我自由填寫。需求明確後，請幫我建立流程草稿。',
  },
  'ja-JP': {
    guided: 'Flower と設計', guidedHint: '質問に答えてフローを組み立てます。',
    guidedPrompt: 'まず自動化したいことを聞いてください。一度に一つずつ質問し、選択肢のほかに自分の言葉でも答えられるようにしてください。要件がそろったらフローの下書きを作成してください。',
  },
  'ko-KR': {
    guided: 'Flower와 설계', guidedHint: '질문에 답하며 흐름을 구성하세요.',
    guidedPrompt: '먼저 무엇을 자동화하고 싶은지 물어봐 주세요. 한 번에 하나씩 질문하고, 선택지를 고르거나 직접 답할 수 있게 해 주세요. 요구 사항이 모이면 흐름 초안을 만들어 주세요.',
  },
  'fr-FR': {
    guided: 'Concevoir avec Flower', guidedHint: 'Précisez votre flux en répondant à quelques questions.', guidedPrompt: 'Demandez-moi d’abord ce que je souhaite automatiser. Posez une question à la fois, avec des choix et une réponse libre. Quand tout est clair, créez le brouillon du flux.',
  },
  'de-DE': {
    guided: 'Mit Flower gestalten', guidedHint: 'Gestalten Sie den Ablauf im Gespräch.', guidedPrompt: 'Fragen Sie zuerst, was ich automatisieren möchte. Stellen Sie jeweils eine Frage mit Optionen und Platz für meine eigene Antwort. Erstellen Sie den Entwurf, sobald alles Nötige geklärt ist.',
  },
  'es-ES': {
    guided: 'Diseñar con Flower', guidedHint: 'Define tu flujo respondiendo a unas preguntas.', guidedPrompt: 'Pregúntame primero qué quiero automatizar. Haz una pregunta cada vez, con opciones y espacio para responder con mis palabras. Cuando tengas lo necesario, crea el borrador del flujo.',
  },
  'pt-BR': {
    guided: 'Criar com o Flower', guidedHint: 'Defina o fluxo respondendo a algumas perguntas.', guidedPrompt: 'Primeiro, pergunte o que quero automatizar. Faça uma pergunta por vez, com opções e espaço para responder com minhas palavras. Quando tiver as informações necessárias, crie o rascunho do fluxo.',
  },
  'ru-RU': {
    guided: 'Создать с Flower', guidedHint: 'Ответьте на вопросы, чтобы составить процесс.', guidedPrompt: 'Сначала спросите, что я хочу автоматизировать. Задавайте по одному вопросу, предлагайте варианты и оставляйте возможность ответить своими словами. Когда всё необходимое станет ясно, создайте черновик процесса.',
  },
};
