import type { RedevenLocale } from '../i18n';

export const templateIDs = ['single', 'batch', 'refine', 'compare', 'track'] as const;
export type TemplateID = typeof templateIDs[number];
type Copy = {
  templates: string; templateHint: string; guided: string; guidedHint: string; guidedPrompt: string;
  prompt: string; send: string; suggestions: string; accessibleHint: string;
  recipes: Record<TemplateID, readonly [title: string, prompt: string]>;
};
export const automationCreationMessages: Record<RedevenLocale, Copy> = {
  'en-US': {
    templates: 'Use a template', templateHint: 'Choose a starting point and edit the prompt.', guided: 'Design with Flower', guidedHint: 'Answer a few questions to shape your workflow.',
    guidedPrompt: 'Start by asking what I want to accomplish. Ask one question at a time, with useful choices or room for my own answer. Once you have what you need, build my workflow draft.',
    prompt: 'Workflow prompt', send: 'Send to Flower', suggestions: 'Suggested values', accessibleHint: 'Edit any text. Click a bracketed value or press Alt and Down Arrow inside it for suggestions.', recipes: {
      single: ['Complete a task', 'When [I start the workflow|a new day begins|the week begins], use [the project files|the sources I provide|public web sources] to [extract the key points|organize the material|identify open questions].\n\nDeliver [a concise document|a table|a checklist] and flag anything that still needs my attention.'],
      batch: ['Process each item', 'For each [file|record|link] in [the project directory|my list of inputs|the source document], [summarize its contents|check its format|extract the relevant fields].\n\nCombine the results into [one table|a document|separate files] and list any items that could not be processed.'],
      refine: ['Check and improve', 'Review [a draft document|a set of records|the project files] for [completeness|accuracy|consistency].\n\n[Suggest improvements|Prepare a revised copy|List only the issues] and deliver [an annotated document|a checklist|a comparison table] with the reasons for each change.'],
      compare: ['Compare options', 'Compare [the options I provide|the available versions|the proposed approaches] by [cost and benefit|risks and limitations|fit with my requirements].\n\nPresent [a comparison table|a ranked shortlist|a decision brief] and explain the main trade-offs.'],
      track: ['Track changes', 'Check [the project files|the sources I provide|a list of links] [every Monday at 09:00|every day at 09:00|when I start the workflow]. Compare with the previous result and identify [substantive changes|new items|exceptions].\n\nKeep [a change log|a short summary|a table] and distinguish the first observation from later changes.'],
    } },
  'zh-CN': {
    templates: '模板填空', templateHint: '选一份提示词模板，改成你需要的流程。', guided: '与 Flower 对话', guidedHint: '让 Flower 提问，一起明确流程怎么做。',
    guidedPrompt: '请先问我想自动完成什么。每次问一个问题，给我几个合适的选项，也允许我自己填写。需求明确后，请帮我创建流程草稿。',
    prompt: '流程提示词', send: '发送给 Flower', suggestions: '可选内容', accessibleHint: '全文均可编辑。点击括号内容，或将光标放在其中并按 Alt 和向下箭头，即可选择建议值。', recipes: {
      single: ['完成任务', '在[我手动启动时|每天早上 9 点|每周一早上 9 点]，请根据[项目文件|我提供的资料|公开网络资料]，帮我[提取关键信息|整理现有材料|找出待解决的问题]。\n\n将结果整理成[一份简明文档|一张表格|一份清单]，标出仍需我确认的事项。'],
      batch: ['逐项处理', '请遍历[项目目录|我提供的清单|源文档]中的每个[文件|条目|链接]，逐项[概括主要内容|检查格式|提取指定字段]。\n\n把结果汇总成[一张表格|一份文档|多个独立文件]，并单独列出未能处理的项及原因。'],
      refine: ['检查改进', '请检查[文档草稿|一组记录|项目文件]的[完整性|准确性|一致性]。\n\n针对发现的问题，[提出改进建议|生成一份修订稿|仅列出问题]，以[批注文档|核对清单|对照表]交付，并说明每项判断的依据。'],
      compare: ['比较选择', '请对比[我提供的选项|不同版本|备选方案]，重点考虑[成本与收益|风险与限制|需求匹配度]。\n\n用[对照表|排序清单|决策简报]展示结果，说明各选项之间最重要的取舍。'],
      track: ['跟踪变化', '请在[每周一早上 9 点|每天早上 9 点|我手动启动时]检查[项目文件|我提供的资料|一组链接]，与上次结果对比，找出[实质变化|新增条目|异常情况]。\n\n保留[变更记录|简短摘要|对照表]；首次检查时记录初始状态，供下次比较。'],
    } },
  'zh-TW': {
    templates: '範本填空', templateHint: '選一份提示詞範本，改成你需要的流程。', guided: '與 Flower 對話', guidedHint: '透過 Flower 的提問，一起釐清流程。',
    guidedPrompt: '請先問我想自動完成什麼。每次問一個問題，提供合適的選項，也讓我自由填寫。需求明確後，請幫我建立流程草稿。',
    prompt: '流程提示詞', send: '傳送給 Flower', suggestions: '建議內容', accessibleHint: '全文皆可編輯。點選括號內容，或將游標置於其中並按 Alt 和向下鍵，即可選擇建議值。', recipes: {
      single: ['完成任務', '在[我手動啟動時|每天上午 9 點|每週一上午 9 點]，請根據[專案檔案|我提供的資料|公開網路資料]，幫我[擷取關鍵資訊|整理現有素材|找出待解決的問題]。\n\n將結果整理成[一份簡明文件|一張表格|一份清單]，標示仍需我確認的事項。'],
      batch: ['逐項處理', '請逐一處理[專案目錄|我提供的清單|來源文件]中的每個[檔案|項目|連結]，分別[摘要主要內容|檢查格式|擷取指定欄位]。\n\n將結果彙整成[一張表格|一份文件|多個獨立檔案]，並列出無法處理的項目及原因。'],
      refine: ['檢查改進', '請檢查[文件草稿|一組紀錄|專案檔案]的[完整性|正確性|一致性]。\n\n針對發現的問題，[提出改善建議|產生一份修訂稿|僅列出問題]，以[註解文件|檢核清單|對照表]交付，並說明判斷依據。'],
      compare: ['比較選項', '請比較[我提供的選項|不同版本|備選方案]，著重考量[成本與效益|風險與限制|需求契合度]。\n\n用[對照表|排序清單|決策摘要]呈現結果，說明最重要的取捨。'],
      track: ['追蹤變更', '請在[每週一上午 9 點|每天上午 9 點|我手動啟動時]檢查[專案檔案|我提供的資料|一組連結]，與上次結果比較，找出[實質變化|新增項目|異常情況]。\n\n保留[變更紀錄|簡短摘要|對照表]；首次檢查時記下初始狀態，供下次比較。'],
    } },
  'ja-JP': {
    templates: 'テンプレートから作成', templateHint: 'テンプレートを選び、プロンプトを編集します。', guided: 'Flower と設計', guidedHint: '質問に答えてフローを組み立てます。',
    guidedPrompt: 'まず自動化したいことを聞いてください。一度に一つずつ質問し、選択肢のほかに自分の言葉でも答えられるようにしてください。要件がそろったらフローの下書きを作成してください。',
    prompt: 'フローのプロンプト', send: 'Flower に送信', suggestions: '候補', accessibleHint: '全文を編集できます。括弧内をクリックするか、その中で Alt と下矢印を押すと候補を選べます。', recipes: {
      single: ['タスクを完了', '[手動で開始したとき|毎朝9時|毎週月曜の朝9時]に、[プロジェクトのファイル|指定した資料|公開ウェブ情報]から[要点を抽出|資料を整理|未解決の問題を特定]してください。\n\n結果を[短い文書|表|チェックリスト]にまとめ、確認が必要な点を示してください。'],
      batch: ['項目ごとに処理', '[プロジェクトフォルダー|指定リスト|元の文書]にある[ファイル|項目|リンク]ごとに[内容を要約|形式を確認|指定項目を抽出]してください。\n\n結果を[表|文書|個別ファイル]にまとめ、処理できなかった項目を示してください。'],
      refine: ['確認と改善', '[文書の草案|記録の一覧|プロジェクトのファイル]の[完全性|正確さ|一貫性]を確認してください。\n\n[改善案を提示|修正版を作成|問題点のみ列挙]し、根拠を添えて[注釈付き文書|チェックリスト|比較表]にまとめてください。'],
      compare: ['選択肢を比較', '[指定した選択肢|各バージョン|代替案]を[費用対効果|リスクと制約|要件への適合度]で比較してください。\n\n[比較表|順位付きリスト|判断資料]にまとめ、主な利点と欠点を説明してください。'],
      track: ['変化を追跡', '[毎週月曜の朝9時|毎朝9時|手動で開始したとき]に[プロジェクトのファイル|指定した資料|リンクの一覧]を確認し、前回からの[重要な変更|追加項目|例外]を特定してください。\n\n初回は基準となる状態を記録し、以降は[変更履歴|短い要約|比較表]にまとめてください。'],
    } },
  'ko-KR': {
    templates: '템플릿으로 만들기', templateHint: '템플릿을 선택하고 프롬프트를 수정하세요.', guided: 'Flower와 설계', guidedHint: '질문에 답하며 흐름을 구성하세요.',
    guidedPrompt: '먼저 무엇을 자동화하고 싶은지 물어봐 주세요. 한 번에 하나씩 질문하고, 선택지를 고르거나 직접 답할 수 있게 해 주세요. 요구 사항이 모이면 흐름 초안을 만들어 주세요.',
    prompt: '흐름 프롬프트', send: 'Flower에 보내기', suggestions: '추천 값', accessibleHint: '전체 문장을 편집할 수 있습니다. 괄호 안을 클릭하거나 그 안에서 Alt와 아래쪽 화살표를 누르면 추천 값이 열립니다.', recipes: {
      single: ['작업 완료', '[수동으로 시작할 때|매일 오전 9시|매주 월요일 오전 9시]에 [프로젝트 파일|제공한 자료|공개 웹 자료]에서 [핵심 정보 추출|자료 정리|미해결 문제 파악] 작업을 수행해 주세요.\n\n결과는 [간략한 문서|표|체크리스트] 형식으로 정리하고 확인할 사항을 표시해 주세요.'],
      batch: ['항목별 처리', '[프로젝트 폴더|제공한 목록|원본 문서]의 각 [파일|항목|링크]에 대해 [내용 요약|형식 검사|지정 필드 추출] 작업을 수행해 주세요.\n\n결과는 [표|문서|개별 파일] 형식으로 정리하고 처리하지 못한 항목을 알려 주세요.'],
      refine: ['검토 및 개선', '[문서 초안|기록 목록|프로젝트 파일]의 [완전성|정확성|일관성]을 검토해 주세요.\n\n[개선안 제시|수정본 작성|문제점만 정리] 후 근거를 포함해 [주석 문서|체크리스트|비교표] 형식으로 전달해 주세요.'],
      compare: ['대안 비교', '[제공한 선택지|여러 버전|대안]을 [비용과 효과|위험과 제약|요구 사항 충족도] 기준으로 비교해 주세요.\n\n결과를 [비교표|우선순위 목록|의사결정 요약] 형식으로 작성하고 장단점을 설명해 주세요.'],
      track: ['변경 추적', '[매주 월요일 오전 9시|매일 오전 9시|수동으로 시작할 때]에 [프로젝트 파일|제공한 자료|링크 목록]을 확인하고 지난 결과와 비교해 [주요 변경|새 항목|예외]을 찾아 주세요.\n\n첫 확인은 기준으로 남기고 이후 결과는 [변경 기록|간단한 요약|비교표] 형식으로 작성해 주세요.'],
    } },
  'fr-FR': {
    templates: 'Utiliser un modèle', templateHint: 'Choisissez un modèle et adaptez la consigne.', guided: 'Concevoir avec Flower', guidedHint: 'Précisez votre flux en répondant à quelques questions.', guidedPrompt: 'Demandez-moi d’abord ce que je souhaite automatiser. Posez une question à la fois, avec des choix et une réponse libre. Quand tout est clair, créez le brouillon du flux.',
    prompt: 'Consigne du flux', send: 'Envoyer à Flower', suggestions: 'Valeurs proposées', accessibleHint: 'Modifiez tout le texte. Cliquez entre crochets ou appuyez sur Alt et Flèche bas pour les suggestions.', recipes: {
      single: ['Accomplir une tâche', '[Au lancement manuel|Chaque matin à 9 h|Chaque lundi à 9 h], utilisez [les fichiers du projet|les sources fournies|des sources web publiques] pour [extraire les points clés|classer les informations|repérer les questions ouvertes].\n\nPrésentez [un document concis|un tableau|une liste de contrôle] et signalez les points à confirmer.'],
      batch: ['Traiter chaque élément', 'Pour chaque [fichier|élément|lien] de [mon dossier de projet|ma liste|mon document source], [résumez le contenu|vérifiez le format|extrayez les champs utiles].\n\nRéunissez les résultats dans [un tableau|un document|des fichiers distincts] et listez les éléments non traités.'],
      refine: ['Vérifier et améliorer', 'Évaluez [mon brouillon|les données fournies|les fichiers du projet] selon [leur exhaustivité|leur exactitude|leur cohérence].\n\n[Proposez des améliorations|Préparez une révision|Listez les problèmes] dans [un document annoté|une liste de contrôle|un tableau comparatif] en justifiant vos observations.'],
      compare: ['Comparer des options', 'Comparez [les options fournies|les versions disponibles|les approches proposées] selon [les coûts et bénéfices|les risques et limites|mes besoins].\n\nPrésentez [un tableau comparatif|une liste classée|une note de décision] et expliquez les compromis.'],
      track: ['Suivre les changements', '[Chaque lundi à 9 h|Chaque matin à 9 h|Au lancement manuel], vérifiez [les fichiers du projet|les sources fournies|une liste de liens] et repérez [les changements majeurs|les nouveautés|les exceptions] par rapport au dernier relevé.\n\nConservez [un journal|un bref résumé|un tableau] en distinguant le relevé initial.'],
    } },
  'de-DE': {
    templates: 'Vorlage verwenden', templateHint: 'Vorlage auswählen und den Auftrag anpassen.', guided: 'Mit Flower gestalten', guidedHint: 'Gestalten Sie den Ablauf im Gespräch.', guidedPrompt: 'Fragen Sie zuerst, was ich automatisieren möchte. Stellen Sie jeweils eine Frage mit Optionen und Platz für meine eigene Antwort. Erstellen Sie den Entwurf, sobald alles Nötige geklärt ist.',
    prompt: 'Auftrag für den Ablauf', send: 'An Flower senden', suggestions: 'Vorschläge', accessibleHint: 'Der gesamte Text ist editierbar. Klicken Sie in eine Klammer oder drücken Sie dort Alt und Pfeil nach unten für Vorschläge.', recipes: {
      single: ['Aufgabe erledigen', 'Nutzen Sie [beim manuellen Start|täglich um 9 Uhr|montags um 9 Uhr] [die Projektdateien|meine Quellen|öffentliche Webquellen], um [Kernpunkte zu extrahieren|Material zu ordnen|offene Fragen zu finden].\n\nErstellen Sie [einen Kurzbericht|eine Tabelle|eine Checkliste] und markieren Sie offene Punkte.'],
      batch: ['Elemente verarbeiten', 'Bearbeiten Sie in [meinem Projektordner|meiner Liste|meinem Quelldokument] alle [Dateien|Einträge|Links]: [Inhalte zusammenfassen|Format prüfen|Felder extrahieren].\n\nSammeln Sie die Ergebnisse in [einer Tabelle|einem Dokument|einzelnen Dateien] und nennen Sie nicht bearbeitete Elemente.'],
      refine: ['Prüfen und verbessern', 'Prüfen Sie [einen Entwurf|die Datensätze|die Projektdateien] auf [Vollständigkeit|Richtigkeit|Konsistenz].\n\n[Schlagen Sie Verbesserungen vor|Erstellen Sie eine Überarbeitung|Listen Sie die Probleme auf] und begründen Sie Ihre Einschätzung in [einem kommentierten Dokument|einer Checkliste|einer Vergleichstabelle].'],
      compare: ['Optionen vergleichen', 'Vergleichen Sie [meine Optionen|die Versionen|die Lösungsansätze] hinsichtlich [Kosten und Nutzen|Risiken und Grenzen|meiner Anforderungen].\n\nErstellen Sie [eine Vergleichstabelle|eine Rangliste|eine Entscheidungsvorlage] und erläutern Sie die Zielkonflikte.'],
      track: ['Änderungen verfolgen', 'Prüfen Sie [montags um 9 Uhr|täglich um 9 Uhr|beim manuellen Start] [die Projektdateien|meine Quellen|eine Linkliste] auf [wesentliche Änderungen|neue Einträge|Ausnahmen] gegenüber dem letzten Stand.\n\nHalten Sie den Ausgangsstand und spätere Änderungen in [einem Protokoll|einer Zusammenfassung|einer Tabelle] fest.'],
    } },
  'es-ES': {
    templates: 'Usar una plantilla', templateHint: 'Elige una plantilla y edita la instrucción.', guided: 'Diseñar con Flower', guidedHint: 'Define tu flujo respondiendo a unas preguntas.', guidedPrompt: 'Pregúntame primero qué quiero automatizar. Haz una pregunta cada vez, con opciones y espacio para responder con mis palabras. Cuando tengas lo necesario, crea el borrador del flujo.',
    prompt: 'Instrucción del flujo', send: 'Enviar a Flower', suggestions: 'Valores sugeridos', accessibleHint: 'Edita el texto completo. Haz clic entre corchetes o pulsa Alt y Flecha abajo dentro de ellos para ver sugerencias.', recipes: {
      single: ['Completar una tarea', '[Al iniciar manualmente|Cada día a las 9:00|Cada lunes a las 9:00], usa [los archivos del proyecto|mis fuentes|fuentes web públicas] para [extraer los puntos clave|organizar el material|identificar preguntas abiertas].\n\nEntrega [un documento breve|una tabla|una lista de comprobación] y señala lo que deba confirmar.'],
      batch: ['Procesar elementos', 'Para cada [archivo|registro|enlace] de [la carpeta del proyecto|mi lista|el documento fuente], [resume el contenido|comprueba el formato|extrae los campos relevantes].\n\nReúne los resultados en [una tabla|un documento|archivos separados] e indica los elementos pendientes.'],
      refine: ['Revisar y mejorar', 'Revisa [mi borrador|los registros|los archivos del proyecto] en cuanto a [integridad|exactitud|coherencia].\n\n[Propón mejoras|Prepara una revisión|Enumera los problemas] y justifica cada punto en [un documento anotado|una lista de comprobación|una tabla comparativa].'],
      compare: ['Comparar opciones', 'Compara [mis opciones|las versiones|las propuestas] según [costes y beneficios|riesgos y límites|mis requisitos].\n\nPresenta [una tabla comparativa|una lista ordenada|una nota de decisión] y explica las principales ventajas e inconvenientes.'],
      track: ['Seguir cambios', '[Cada lunes a las 9:00|Cada día a las 9:00|Al iniciar manualmente], revisa [los archivos del proyecto|mis fuentes|una lista de enlaces] e identifica [cambios importantes|novedades|excepciones] respecto al último resultado.\n\nGuarda [un historial|un resumen|una tabla] y distingue la observación inicial.'],
    } },
  'pt-BR': {
    templates: 'Usar um modelo', templateHint: 'Escolha um modelo e adapte a instrução.', guided: 'Criar com o Flower', guidedHint: 'Defina o fluxo respondendo a algumas perguntas.', guidedPrompt: 'Primeiro, pergunte o que quero automatizar. Faça uma pergunta por vez, com opções e espaço para responder com minhas palavras. Quando tiver as informações necessárias, crie o rascunho do fluxo.',
    prompt: 'Instrução do fluxo', send: 'Enviar ao Flower', suggestions: 'Valores sugeridos', accessibleHint: 'Edite o texto inteiro. Clique entre colchetes ou pressione Alt e Seta para baixo dentro deles para ver sugestões.', recipes: {
      single: ['Concluir uma tarefa', '[Ao iniciar manualmente|Todos os dias às 9h|Toda segunda-feira às 9h], use [os arquivos do projeto|minhas fontes|fontes públicas da web] para [extrair os pontos principais|organizar o material|identificar questões em aberto].\n\nEntregue [um documento breve|uma tabela|uma lista de verificação] e indique os pontos que exigem confirmação.'],
      batch: ['Processar cada item', 'Para cada [arquivo|registro|link] em [minha pasta do projeto|minha lista|meu documento de origem], [resuma o conteúdo|confira o formato|extraia os campos relevantes].\n\nReúna os resultados em [uma tabela|um documento|arquivos separados] e liste os itens não processados.'],
      refine: ['Verificar e melhorar', 'Avalie [meu rascunho|os registros|os arquivos do projeto] quanto a [completude|precisão|consistência].\n\n[Sugira melhorias|Prepare uma revisão|Liste os problemas] e justifique cada ponto em [um documento comentado|uma lista de verificação|uma tabela comparativa].'],
      compare: ['Comparar opções', 'Compare [minhas opções|as versões disponíveis|as propostas] com base em [custos e benefícios|riscos e limites|meus requisitos].\n\nApresente [uma tabela comparativa|uma lista ordenada|um parecer] e explique as principais vantagens e desvantagens.'],
      track: ['Acompanhar mudanças', '[Toda segunda-feira às 9h|Todos os dias às 9h|Ao iniciar manualmente], verifique [os arquivos do projeto|minhas fontes|uma lista de links] e identifique [mudanças relevantes|novos itens|exceções] em relação ao resultado anterior.\n\nMantenha [um histórico|um resumo|uma tabela] e diferencie a observação inicial.'],
    } },
  'ru-RU': {
    templates: 'Использовать шаблон', templateHint: 'Выберите шаблон и отредактируйте запрос.', guided: 'Создать с Flower', guidedHint: 'Ответьте на вопросы, чтобы составить процесс.', guidedPrompt: 'Сначала спросите, что я хочу автоматизировать. Задавайте по одному вопросу, предлагайте варианты и оставляйте возможность ответить своими словами. Когда всё необходимое станет ясно, создайте черновик процесса.',
    prompt: 'Запрос для процесса', send: 'Отправить в Flower', suggestions: 'Варианты', accessibleHint: 'Весь текст можно редактировать. Нажмите на значение в скобках или используйте Alt и стрелку вниз внутри скобок для выбора варианта.', recipes: {
      single: ['Выполнить задачу', '[При ручном запуске|Каждый день в 9:00|По понедельникам в 9:00] используйте [файлы проекта|мои источники|открытые веб-источники], чтобы [выделить главное|систематизировать материалы|найти открытые вопросы].\n\nПодготовьте [краткий документ|таблицу|контрольный список] и отметьте, что требует подтверждения.'],
      batch: ['Обработать элементы', 'Для каждого объекта типа [файл|запись|ссылка] из [папки проекта|моего списка|исходного документа] выполните [краткий пересказ|проверку формата|извлечение полей].\n\nСоберите результаты в [таблицу|документ|отдельные файлы] и перечислите необработанные элементы.'],
      refine: ['Проверить и улучшить', 'Проверьте [черновик документа|набор записей|файлы проекта] на [полноту|точность|согласованность].\n\n[Предложите улучшения|Подготовьте исправленную версию|Перечислите проблемы] и обоснуйте выводы в виде [документа с замечаниями|контрольного списка|сравнительной таблицы].'],
      compare: ['Сравнить варианты', 'Сравните [мои варианты|доступные версии|предложенные подходы] по критерию [затрат и пользы|рисков и ограничений|соответствия требованиям].\n\nПодготовьте [сравнительную таблицу|рейтинг|записку для принятия решения] и поясните основные компромиссы.'],
      track: ['Отслеживать изменения', '[По понедельникам в 9:00|Каждый день в 9:00|При ручном запуске] проверяйте [файлы проекта|мои источники|список ссылок]. Определяйте [существенные изменения|новые элементы|исключения] относительно прошлого результата.\n\nВедите [журнал изменений|краткую сводку|таблицу], отдельно отмечая исходное состояние.'],
    } },
};
