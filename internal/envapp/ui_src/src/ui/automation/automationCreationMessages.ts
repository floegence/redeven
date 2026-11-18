import type { RedevenLocale } from '../i18n';

export const templateIDs = ['single', 'batch', 'refine', 'compare', 'track'] as const;
export type TemplateID = typeof templateIDs[number];
type Copy = {
  templates: string; templateHint: string; guided: string; guidedHint: string; guidedPrompt: string;
  prompt: string; send: string; suggestions: string; accessibleHint: string;
};
export const automationCreationMessages: Record<RedevenLocale, Copy> = {
  'en-US': {
    templates: 'Use a template', templateHint: 'Choose a starting point and edit the prompt.', guided: 'Design with Flower', guidedHint: 'Answer a few questions to shape your workflow.',
    guidedPrompt: 'Start by asking what I want to accomplish. Ask one question at a time, with useful choices or room for my own answer. Once you have what you need, build my workflow draft.',
    prompt: 'Workflow prompt', send: 'Send to Flower', suggestions: 'Suggested values', accessibleHint: 'Edit any text. Click a bracketed value or press Alt and Down Arrow inside it for suggestions.',
  },
  'zh-CN': {
    templates: '模板填空', templateHint: '选一份提示词模板，改成你需要的流程。', guided: '与 Flower 对话', guidedHint: '让 Flower 提问，一起明确流程怎么做。',
    guidedPrompt: '请先问我想自动完成什么。每次问一个问题，给我几个合适的选项，也允许我自己填写。需求明确后，请帮我创建流程草稿。',
    prompt: '流程提示词', send: '发送给 Flower', suggestions: '可选内容', accessibleHint: '全文均可编辑。点击括号内容，或将光标放在其中并按 Alt 和向下箭头，即可选择建议值。',
  },
  'zh-TW': {
    templates: '範本填空', templateHint: '選一份提示詞範本，改成你需要的流程。', guided: '與 Flower 對話', guidedHint: '透過 Flower 的提問，一起釐清流程。',
    guidedPrompt: '請先問我想自動完成什麼。每次問一個問題，提供合適的選項，也讓我自由填寫。需求明確後，請幫我建立流程草稿。',
    prompt: '流程提示詞', send: '傳送給 Flower', suggestions: '建議內容', accessibleHint: '全文皆可編輯。點選括號內容，或將游標置於其中並按 Alt 和向下鍵，即可選擇建議值。',
  },
  'ja-JP': {
    templates: 'テンプレートから作成', templateHint: 'テンプレートを選び、プロンプトを編集します。', guided: 'Flower と設計', guidedHint: '質問に答えてフローを組み立てます。',
    guidedPrompt: 'まず自動化したいことを聞いてください。一度に一つずつ質問し、選択肢のほかに自分の言葉でも答えられるようにしてください。要件がそろったらフローの下書きを作成してください。',
    prompt: 'フローのプロンプト', send: 'Flower に送信', suggestions: '候補', accessibleHint: '全文を編集できます。括弧内をクリックするか、その中で Alt と下矢印を押すと候補を選べます。',
  },
  'ko-KR': {
    templates: '템플릿으로 만들기', templateHint: '템플릿을 선택하고 프롬프트를 수정하세요.', guided: 'Flower와 설계', guidedHint: '질문에 답하며 흐름을 구성하세요.',
    guidedPrompt: '먼저 무엇을 자동화하고 싶은지 물어봐 주세요. 한 번에 하나씩 질문하고, 선택지를 고르거나 직접 답할 수 있게 해 주세요. 요구 사항이 모이면 흐름 초안을 만들어 주세요.',
    prompt: '흐름 프롬프트', send: 'Flower에 보내기', suggestions: '추천 값', accessibleHint: '전체 문장을 편집할 수 있습니다. 괄호 안을 클릭하거나 그 안에서 Alt와 아래쪽 화살표를 누르면 추천 값이 열립니다.',
  },
  'fr-FR': {
    templates: 'Utiliser un modèle', templateHint: 'Choisissez un modèle et adaptez la consigne.', guided: 'Concevoir avec Flower', guidedHint: 'Précisez votre flux en répondant à quelques questions.', guidedPrompt: 'Demandez-moi d’abord ce que je souhaite automatiser. Posez une question à la fois, avec des choix et une réponse libre. Quand tout est clair, créez le brouillon du flux.',
    prompt: 'Consigne du flux', send: 'Envoyer à Flower', suggestions: 'Valeurs proposées', accessibleHint: 'Modifiez tout le texte. Cliquez entre crochets ou appuyez sur Alt et Flèche bas pour les suggestions.',
  },
  'de-DE': {
    templates: 'Vorlage verwenden', templateHint: 'Vorlage auswählen und den Auftrag anpassen.', guided: 'Mit Flower gestalten', guidedHint: 'Gestalten Sie den Ablauf im Gespräch.', guidedPrompt: 'Fragen Sie zuerst, was ich automatisieren möchte. Stellen Sie jeweils eine Frage mit Optionen und Platz für meine eigene Antwort. Erstellen Sie den Entwurf, sobald alles Nötige geklärt ist.',
    prompt: 'Auftrag für den Ablauf', send: 'An Flower senden', suggestions: 'Vorschläge', accessibleHint: 'Der gesamte Text ist editierbar. Klicken Sie in eine Klammer oder drücken Sie dort Alt und Pfeil nach unten für Vorschläge.',
  },
  'es-ES': {
    templates: 'Usar una plantilla', templateHint: 'Elige una plantilla y edita la instrucción.', guided: 'Diseñar con Flower', guidedHint: 'Define tu flujo respondiendo a unas preguntas.', guidedPrompt: 'Pregúntame primero qué quiero automatizar. Haz una pregunta cada vez, con opciones y espacio para responder con mis palabras. Cuando tengas lo necesario, crea el borrador del flujo.',
    prompt: 'Instrucción del flujo', send: 'Enviar a Flower', suggestions: 'Valores sugeridos', accessibleHint: 'Edita el texto completo. Haz clic entre corchetes o pulsa Alt y Flecha abajo dentro de ellos para ver sugerencias.',
  },
  'pt-BR': {
    templates: 'Usar um modelo', templateHint: 'Escolha um modelo e adapte a instrução.', guided: 'Criar com o Flower', guidedHint: 'Defina o fluxo respondendo a algumas perguntas.', guidedPrompt: 'Primeiro, pergunte o que quero automatizar. Faça uma pergunta por vez, com opções e espaço para responder com minhas palavras. Quando tiver as informações necessárias, crie o rascunho do fluxo.',
    prompt: 'Instrução do fluxo', send: 'Enviar ao Flower', suggestions: 'Valores sugeridos', accessibleHint: 'Edite o texto inteiro. Clique entre colchetes ou pressione Alt e Seta para baixo dentro deles para ver sugestões.',
  },
  'ru-RU': {
    templates: 'Использовать шаблон', templateHint: 'Выберите шаблон и отредактируйте запрос.', guided: 'Создать с Flower', guidedHint: 'Ответьте на вопросы, чтобы составить процесс.', guidedPrompt: 'Сначала спросите, что я хочу автоматизировать. Задавайте по одному вопросу, предлагайте варианты и оставляйте возможность ответить своими словами. Когда всё необходимое станет ясно, создайте черновик процесса.',
    prompt: 'Запрос для процесса', send: 'Отправить в Flower', suggestions: 'Варианты', accessibleHint: 'Весь текст можно редактировать. Нажмите на значение в скобках или используйте Alt и стрелку вниз внутри скобок для выбора варианта.',
  },
};
