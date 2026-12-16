import type { RedevenLocale } from '../localeMeta';

export const replyProof = {
  'zh-CN': {link:'粘贴已发回复的 GitHub 评论链接',check:'核对回帖',failed:'未能核实这条回复。请检查原讨论，不会自动重发。',expires:'截止'},
  'zh-TW': {link:'貼上已傳送回覆的 GitHub 留言連結',check:'核對回覆',failed:'無法核實這則回覆。請查看原討論串，不會自動重送。',expires:'截止'},
  'en-US': {link:'Paste the GitHub link to the posted reply',check:'Verify reply',failed:'Could not verify the reply. Check the original thread. Nothing will be resent.',expires:'Expires'},
  'de-DE': {link:'GitHub-Link zur gesendeten Antwort einfügen',check:'Antwort prüfen',failed:'Antwort nicht bestätigt. Prüfe den ursprünglichen Thread. Kein erneuter Versand.',expires:'Gültig bis'},
  'es-ES': {link:'Pega el enlace de GitHub a la respuesta enviada',check:'Verificar respuesta',failed:'No se pudo verificar la respuesta. Revisa el hilo original. No se volverá a enviar.',expires:'Caduca'},
  'fr-FR': {link:'Collez le lien GitHub de la réponse publiée',check:'Vérifier la réponse',failed:'Réponse non vérifiée. Consultez le fil d’origine. Aucun nouvel envoi.',expires:'Expire le'},
  'ja-JP': {link:'投稿した返信の GitHub リンクを貼り付け',check:'返信を照合',failed:'返信を確認できませんでした。元のスレッドを確認してください。再送はしません。',expires:'期限'},
  'ko-KR': {link:'게시된 답글의 GitHub 링크 붙여넣기',check:'답글 확인',failed:'답글을 확인할 수 없습니다. 원래 대화를 확인하세요. 다시 보내지 않습니다.',expires:'만료'},
  'pt-BR': {link:'Cole o link do GitHub para a resposta publicada',check:'Verificar resposta',failed:'Não foi possível verificar a resposta. Confira a conversa original. Nada será reenviado.',expires:'Expira em'},
  'ru-RU': {link:'Вставьте ссылку GitHub на отправленный ответ',check:'Проверить ответ',failed:'Ответ не подтверждён. Проверьте исходное обсуждение. Повторной отправки не будет.',expires:'До'},
} satisfies Record<RedevenLocale,Record<'link'|'check'|'failed'|'expires',string>>;

type AnswerLabels = Record<'configure'|'ask'|'limit'|'privacy'|'policy'|'automatic'|'enable'|'confirm'|'draft'|'read'|'review'|'running'|'sent'|'modelError'|'usage'|'stop',string>;

export const projectAnswers = {
  'zh-CN': {
    configure:'文档问答', ask:'让角色起草', limit:'选择可对外分享的项目文档。用空行分段，最多 32 段，每段不超过 2 KiB，全文不超过 16 KiB。',
    privacy:'模型只会收到角色名、问题和下列段落。角色只选一段原文，不读取私聊、不启动 Worker。', policy:'仅处理授权后的新消息。每个项目 24 小时内最多处理 5 条，一次一条。没有合适的答案时交给你处理。',
    automatic:'允许直接把选中的原文发回原讨论', enable:'仅起草，授权 7 天', confirm:'允许自动回复 7 天', draft:'仅起草', read:'审核草稿', review:'需要你答复', running:'角色正在查阅文档…', sent:'原文回复', modelError:'请先在 Flower 中配置可用的环境模型。', usage:'近 24 小时', stop:'停止文档问答',
  },
  'zh-TW': {
    configure:'文件問答', ask:'請角色擬稿', limit:'選擇可對外分享的專案文件。以空行分段，最多 32 段，每段不超過 2 KiB，全文不超過 16 KiB。',
    privacy:'模型只會收到角色名稱、問題及下列段落。角色只選一段原文，不讀取私人對話、不啟動 Worker。', policy:'僅處理授權後的新訊息。每個專案 24 小時內最多處理 5 則，一次一則。沒有適合的答案時交由你處理。',
    automatic:'允許直接將選取的原文回覆至原討論串', enable:'僅擬稿，授權 7 天', confirm:'允許自動回覆 7 天', draft:'僅擬稿', read:'審核草稿', review:'需要你回覆', running:'角色正在查閱文件…', sent:'原文回覆', modelError:'請先在 Flower 中設定可用的環境模型。', usage:'過去 24 小時', stop:'停止文件問答',
  },
  'en-US': {
    configure:'Document answers', ask:'Ask role to draft', limit:'Choose a shareable project document. Separate up to 32 passages with blank lines. Limit: 2 KiB each, 16 KiB total.',
    privacy:'The model receives only the role name, question and passages below. The role picks one exact passage, without private chats or Workers.', policy:'New messages only. Up to 5 per project every 24 hours, one at a time. Unmatched questions stay with you.',
    automatic:'Send the selected passage directly to the original thread', enable:'Allow drafts for 7 days', confirm:'Allow automatic replies for 7 days', draft:'Drafts only', read:'Review draft', review:'Needs your reply', running:'Role is checking the document…', sent:'Quoted reply', modelError:'Configure an available Environment model in Flower first.', usage:'Last 24 hours', stop:'Stop document answers',
  },
  'de-DE': {
    configure:'Dokumentantworten', ask:'Rolle um Entwurf bitten', limit:'Wähle ein teilbares Projektdokument. Bis zu 32 Absätze mit Leerzeilen trennen. Je 2 KiB, insgesamt 16 KiB.',
    privacy:'Das Modell erhält nur Rollenname, Frage und die folgenden Absätze. Die Rolle wählt einen Absatz im Wortlaut, ohne private Chats oder Worker.', policy:'Nur neue Nachrichten. Pro Projekt höchstens 5 in 24 Stunden, jeweils eine. Offene Fragen bleiben bei dir.',
    automatic:'Den gewählten Absatz direkt im ursprünglichen Thread senden', enable:'Entwürfe für 7 Tage erlauben', confirm:'Automatische Antworten für 7 Tage erlauben', draft:'Nur Entwürfe', read:'Entwurf prüfen', review:'Antwort erforderlich', running:'Die Rolle prüft das Dokument…', sent:'Zitat gesendet', modelError:'Richte zuerst ein verfügbares Umgebungsmodell in Flower ein.', usage:'Letzte 24 Stunden', stop:'Dokumentantworten beenden',
  },
  'es-ES': {
    configure:'Respuestas con documentos', ask:'Pedir borrador al rol', limit:'Elige un documento que se pueda compartir. Separa hasta 32 párrafos con líneas en blanco. Máximo: 2 KiB por párrafo y 16 KiB en total.',
    privacy:'El modelo solo recibe el nombre del rol, la pregunta y los párrafos siguientes. El rol elige un párrafo literal sin usar chats privados ni Workers.', policy:'Solo mensajes nuevos. Hasta 5 por proyecto cada 24 horas, de uno en uno. Las preguntas sin respuesta quedan en tus manos.',
    automatic:'Enviar el párrafo elegido directamente al hilo original', enable:'Permitir borradores durante 7 días', confirm:'Permitir respuestas automáticas durante 7 días', draft:'Solo borradores', read:'Revisar borrador', review:'Necesita tu respuesta', running:'El rol está consultando el documento…', sent:'Cita enviada', modelError:'Primero configura un modelo de entorno disponible en Flower.', usage:'Últimas 24 horas', stop:'Desactivar respuestas con documentos',
  },
  'fr-FR': {
    configure:'Réponses sur document', ask:'Demander un brouillon au rôle', limit:'Choisissez un document partageable. Séparez les passages par une ligne vide. Jusqu’à 32 passages de 2 Kio chacun, 16 Kio au total.',
    privacy:'Le modèle reçoit uniquement le nom du rôle, la question et les passages ci-dessous. Le rôle cite un seul passage, sans conversation privée ni Worker.', policy:'Nouveaux messages uniquement. Jusqu’à 5 par projet en 24 heures, un à la fois. Les autres questions vous reviennent.',
    automatic:'Envoyer directement le passage choisi dans le fil d’origine', enable:'Autoriser les brouillons pendant 7 jours', confirm:'Autoriser les réponses automatiques pendant 7 jours', draft:'Brouillons uniquement', read:'Relire le brouillon', review:'Réponse attendue', running:'Le rôle consulte le document…', sent:'Extrait envoyé', modelError:'Configurez d’abord un modèle d’environnement disponible dans Flower.', usage:'Dernières 24 heures', stop:'Arrêter les réponses sur document',
  },
  'ja-JP': {
    configure:'文書から回答', ask:'ロールに下書きを依頼', limit:'外部に共有できる文書を選択してください。空行で最大 32 段落に区切り、各段落は 2 KiB、全体は 16 KiB 以内にします。',
    privacy:'モデルに渡すのはロール名、質問、以下の段落のみです。ロールは原文を 1 段落だけ選び、個人チャットや Worker は使用しません。', policy:'許可後の新着のみ。プロジェクトごとに 24 時間で最大 5 件、1 件ずつ処理します。該当しない質問は手動で回答してください。',
    automatic:'選択した原文を元のスレッドに直接送る', enable:'下書きを 7 日間許可', confirm:'自動返信を 7 日間許可', draft:'下書きのみ', read:'下書きを確認', review:'返信が必要です', running:'ロールが文書を確認中…', sent:'原文で返信', modelError:'先に Flower で利用可能な環境モデルを設定してください。', usage:'過去 24 時間', stop:'文書からの回答を停止',
  },
  'ko-KR': {
    configure:'문서 기반 답변', ask:'역할에 초안 요청', limit:'외부에 공유할 수 있는 프로젝트 문서를 선택하세요. 빈 줄로 최대 32개 문단을 구분하세요. 문단당 2 KiB, 전체 16 KiB까지 가능합니다.',
    privacy:'모델은 역할 이름, 질문과 아래 문단만 받습니다. 비공개 대화나 Worker를 사용하지 않고 한 문단을 그대로 선택합니다.', policy:'승인 후 새 메시지만 프로젝트당 24시간에 최대 5개씩 한 번에 하나만 처리합니다. 적절한 답이 없으면 직접 답변해 주세요.',
    automatic:'선택한 원문을 원래 대화에 바로 보내기', enable:'7일간 초안만 허용', confirm:'7일간 자동 답변 허용', draft:'초안만', read:'초안 검토', review:'직접 답변 필요', running:'역할이 문서를 확인하는 중…', sent:'원문 답변', modelError:'먼저 Flower에서 사용 가능한 환경 모델을 설정하세요.', usage:'지난 24시간', stop:'문서 답변 중지',
  },
  'pt-BR': {
    configure:'Respostas com documentos', ask:'Pedir rascunho à função', limit:'Escolha um documento que possa compartilhar. Separe até 32 trechos com linhas em branco. Limite de 2 KiB por trecho e 16 KiB no total.',
    privacy:'O modelo recebe apenas o nome da função, a pergunta e os trechos abaixo. A função escolhe um trecho literal, sem conversas privadas ou Workers.', policy:'Só novas mensagens. Até 5 por projeto a cada 24 horas, uma por vez. Você responde às perguntas sem correspondência.',
    automatic:'Enviar o trecho escolhido diretamente à conversa original', enable:'Permitir rascunhos por 7 dias', confirm:'Permitir respostas automáticas por 7 dias', draft:'Só rascunhos', read:'Revisar rascunho', review:'Precisa da sua resposta', running:'A função está consultando o documento…', sent:'Trecho enviado', modelError:'Configure primeiro um modelo de ambiente disponível no Flower.', usage:'Últimas 24 horas', stop:'Parar respostas com documentos',
  },
  'ru-RU': {
    configure:'Ответы по документу', ask:'Попросить роль подготовить ответ', limit:'Выберите документ, которым можно делиться. Разделите до 32 абзацев пустыми строками. Не более 2 КиБ на абзац и 16 КиБ всего.',
    privacy:'Модель получит только имя роли, вопрос и абзацы ниже. Роль выберет один дословный отрывок без доступа к личным чатам и агентам.', policy:'Только новые сообщения. До 5 на проект за 24 часа, по одному. Если ответа нет, вопрос останется вам.',
    automatic:'Отправлять выбранный отрывок прямо в исходное обсуждение', enable:'Разрешить черновики на 7 дней', confirm:'Разрешить автоответы на 7 дней', draft:'Только черновики', read:'Проверить черновик', review:'Нужен ваш ответ', running:'Роль проверяет документ…', sent:'Ответ цитатой', modelError:'Сначала настройте доступную модель среды в Flower.', usage:'За 24 часа', stop:'Отключить ответы по документу',
  },
} satisfies Record<RedevenLocale,AnswerLabels>;
