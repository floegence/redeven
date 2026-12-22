import type { RedevenLocale } from '../localeMeta';

export const renewalText = {
  'en-US':{renew:'Renew for 30 minutes',until:'Authorized until',note:'Authorization expired. Renewing keeps the same scope and does not start a Worker.'},
  'zh-CN':{renew:'续期 30 分钟',until:'授权有效至',note:'授权已过期。续期只适用于当前工作，不会自动启动 Worker。'},
  'zh-TW':{renew:'延長 30 分鐘',until:'授權有效至',note:'授權已到期。延長授權僅適用於目前的工作，不會自動啟動 Worker。'},
  'de-DE':{renew:'Um 30 Minuten verlängern',until:'Freigegeben bis',note:'Freigabe abgelaufen. Die Verlängerung gilt nur für diese Arbeit und startet keinen Worker.'},
  'es-ES':{renew:'Renovar por 30 minutos',until:'Autorizado hasta',note:'La autorización caducó. Renovarla conserva el mismo alcance y no inicia un Worker.'},
  'fr-FR':{renew:'Renouveler pour 30 minutes',until:'Autorisation valable jusqu’au',note:'Autorisation expirée. Le renouvellement conserve le même périmètre et ne lance pas de Worker.'},
  'ja-JP':{renew:'30 分間延長',until:'許可期限',note:'許可の期限が切れました。延長はこの作業のみが対象で、Worker は起動しません。'},
  'ko-KR':{renew:'30분 연장',until:'승인 만료',note:'승인이 만료되었습니다. 연장은 현재 작업에만 적용되며 Worker가 시작되지 않습니다.'},
  'pt-BR':{renew:'Renovar por 30 minutos',until:'Autorizado até',note:'A autorização expirou. A renovação mantém o mesmo escopo e não inicia um Worker.'},
  'ru-RU':{renew:'Продлить на 30 минут',until:'Разрешено до',note:'Срок разрешения истёк. Продление действует только для этой задачи и не запускает агента.'},
} satisfies Record<RedevenLocale,Record<'renew'|'until'|'note',string>>;

export const handoffText = {
  'en-US': { take:'Edit work copy', editing:'You’re editing', release:'Return to role', discard:'Discard edits', check:'Discard your edits and release the work copy?', note:'Edit changed text files here. Workers cannot resume while you edit. Returning saves a new copy without starting a Worker.', returned:'Returned to the role. Ask it to continue and verify the new changes.', unsupported:'There are no editable text files in this patch.', failed:'Could not confirm the change. Reopen to check the latest state.' },
  'zh-CN': { take:'接管工作副本', editing:'由你编辑', release:'保存并交还角色', discard:'放弃修改', check:'放弃本次修改并解除接管？', note:'可编辑本次改动中的文本文件。接管期间 Worker 不会继续。交还会保存新副本，不会自动派工。', returned:'已交还角色。请在对话中让角色继续处理并重新验证。', unsupported:'本次变更中没有可编辑的文本文件。', failed:'未能确认操作结果。请重新打开，核对最新状态。' },
  'zh-TW': { take:'接手工作副本', editing:'由你編輯', release:'儲存並交還角色', discard:'捨棄變更', check:'要捨棄這次變更並交還工作副本嗎？', note:'可編輯這次變更中的文字檔。接手期間 Worker 不會繼續。交還時會儲存新副本，不會自動指派工作。', returned:'已交還角色。請在對話中要求角色繼續處理並重新驗證。', unsupported:'這次變更中沒有可編輯的文字檔。', failed:'無法確認操作結果。請重新開啟以確認最新狀態。' },
  'de-DE': { take:'Arbeitskopie bearbeiten', editing:'Du bearbeitest die Kopie', release:'Speichern und zurückgeben', discard:'Änderungen verwerfen', check:'Änderungen verwerfen und die Kopie freigeben?', note:'Bearbeite die geänderten Textdateien. Währenddessen warten die Worker. Die Rückgabe speichert eine neue Kopie, ohne einen Worker zu starten.', returned:'Zurückgegeben. Bitte die Rolle im Chat, fortzufahren und die Änderungen erneut zu prüfen.', unsupported:'Keine bearbeitbaren Textdateien in diesem Patch.', failed:'Ergebnis unklar. Öffne die Ansicht erneut und prüfe den Stand.' },
  'es-ES': { take:'Editar copia de trabajo', editing:'Estás editando', release:'Guardar y devolver al rol', discard:'Descartar cambios', check:'¿Descartar los cambios y liberar la copia?', note:'Edita los archivos de texto modificados. Los Workers esperan mientras editas. Al devolverla se guarda una copia nueva sin iniciar un Worker.', returned:'Copia devuelta. Pide al rol en el chat que continúe y vuelva a verificar los cambios.', unsupported:'Este parche no contiene archivos de texto editables.', failed:'No se pudo confirmar el resultado. Vuelve a abrir la vista para comprobar el estado.' },
  'fr-FR': { take:'Modifier la copie de travail', editing:'Vous modifiez la copie', release:'Enregistrer et rendre au rôle', discard:'Ignorer les modifications', check:'Ignorer vos modifications et libérer la copie ?', note:'Modifiez les fichiers texte concernés. Les Workers attendent pendant la modification. La restitution enregistre une nouvelle copie sans lancer de Worker.', returned:'Copie rendue au rôle. Demandez-lui de reprendre et de vérifier les changements dans la discussion.', unsupported:'Ce correctif ne contient aucun fichier texte modifiable.', failed:'Résultat non confirmé. Rouvrez la vue pour vérifier l’état actuel.' },
  'ja-JP': { take:'作業コピーを編集', editing:'あなたが編集中', release:'保存してロールに返す', discard:'変更を破棄', check:'変更を破棄して作業コピーを解放しますか？', note:'変更されたテキストファイルを編集できます。編集中は Worker が再開しません。返却時には新しいコピーを保存し、Worker は起動しません。', returned:'ロールに返しました。チャットで作業の続行と再検証を依頼してください。', unsupported:'このパッチには編集可能なテキストファイルがありません。', failed:'結果を確認できませんでした。開き直して最新の状態を確認してください。' },
  'ko-KR': { take:'작업 사본 편집', editing:'직접 편집 중', release:'저장하고 역할에 반환', discard:'변경 사항 버리기', check:'변경 사항을 버리고 작업 사본을 반환할까요?', note:'변경된 텍스트 파일을 편집할 수 있습니다. 편집 중에는 Worker가 재개되지 않습니다. 반환하면 새 사본을 저장하며 Worker는 시작하지 않습니다.', returned:'역할에 반환했습니다. 대화에서 계속 진행하고 다시 검증해 달라고 요청하세요.', unsupported:'이 패치에는 편집할 수 있는 텍스트 파일이 없습니다.', failed:'결과를 확인하지 못했습니다. 다시 열어 최신 상태를 확인하세요.' },
  'pt-BR': { take:'Editar cópia de trabalho', editing:'Você está editando', release:'Salvar e devolver à função', discard:'Descartar edições', check:'Descartar suas edições e liberar a cópia?', note:'Edite os arquivos de texto alterados. Os Workers aguardam enquanto você edita. Devolver salva uma nova cópia sem iniciar um Worker.', returned:'Cópia devolvida. Peça à função na conversa que continue e verifique as alterações novamente.', unsupported:'Não há arquivos de texto editáveis neste patch.', failed:'Não foi possível confirmar o resultado. Reabra para conferir o estado atual.' },
  'ru-RU': { take:'Изменить рабочую копию', editing:'Вы редактируете копию', release:'Сохранить и вернуть роли', discard:'Отменить правки', check:'Отменить правки и освободить рабочую копию?', note:'Можно редактировать изменённые текстовые файлы. На это время работа агентов приостановлена. При возврате сохранится новая копия без запуска агента.', returned:'Копия возвращена роли. Попросите её в чате продолжить работу и повторить проверку.', unsupported:'В этом патче нет доступных для редактирования текстовых файлов.', failed:'Не удалось подтвердить результат. Откройте окно заново и проверьте состояние.' },
} satisfies Record<RedevenLocale,Record<'take'|'editing'|'release'|'discard'|'check'|'note'|'returned'|'unsupported'|'failed',string>>;

export const collaboration = {
  'en-US': { worker: 'Worker running', verification: 'Independent check', pending: 'Awaiting receipt', children: 'Subtasks', parent: 'Parent task', report: 'Role report' },
  'zh-CN': { worker: 'Worker 执行中', verification: '独立复测', pending: '待角色签收', children: '子项', parent: '主工作项', report: '角色回报' },
  'zh-TW': { worker: 'Worker 執行中', verification: '獨立複測', pending: '待角色簽收', children: '子項目', parent: '上層工作項目', report: '角色回報' },
  'de-DE': { worker: 'Worker läuft', verification: 'Unabhängige Prüfung', pending: 'Bestätigung ausstehend', children: 'Teilaufgaben', parent: 'Übergeordnete Aufgabe', report: 'Rollenbericht' },
  'es-ES': { worker: 'Agente en ejecución', verification: 'Prueba independiente', pending: 'Acuse pendiente', children: 'Subtareas', parent: 'Tarea principal', report: 'Informe del rol' },
  'fr-FR': { worker: 'Agent en cours d’exécution', verification: 'Test indépendant', pending: 'Réception à confirmer', children: 'Sous-tâches', parent: 'Tâche principale', report: 'Rapport du rôle' },
  'ja-JP': { worker: 'ワーカー実行中', verification: '独立した再テスト', pending: '受領確認待ち', children: 'サブタスク', parent: '親タスク', report: 'ロールの報告' },
  'ko-KR': { worker: '작업 에이전트 실행 중', verification: '독립 재검증', pending: '수신 확인 대기 중', children: '하위 작업', parent: '상위 작업', report: '역할 보고서' },
  'pt-BR': { worker: 'Agente em execução', verification: 'Teste independente', pending: 'Aguardando confirmação', children: 'Subtarefas', parent: 'Tarefa principal', report: 'Relatório da função' },
  'ru-RU': { worker: 'Агент работает', verification: 'Независимая проверка', pending: 'Ждёт подтверждения', children: 'Подзадачи', parent: 'Родительская задача', report: 'Отчёт роли' },
} satisfies Record<RedevenLocale, Record<'worker' | 'verification' | 'pending' | 'children' | 'parent' | 'report', string>>;

export const workProgress = {
  'en-US': { unread:'New result', prerequisites:'Verified prerequisites', policy:'Only listed senders can make requests. You can reply directly or approve work. Automatic receipts contain only the status and receipt ID.' },
  'zh-CN': { unread:'有新结果', prerequisites:'已验收的前置工作', policy:'只接收指定人员的消息。你可以直接答复，或确认后交给角色处理。自动回执仅包含验收状态和回执编号。' },
  'zh-TW': { unread:'有新結果', prerequisites:'已驗收的前置工作', policy:'只接收指定人員的訊息。你可以直接回覆，或確認後交由角色處理。自動回報僅包含驗收狀態與收據編號。' },
  'de-DE': { unread:'Neues Ergebnis', prerequisites:'Geprüfte Vorarbeiten', policy:'Nur gelistete Personen können Anfragen stellen. Du kannst direkt antworten oder die Ausführung freigeben. Automatische Belege enthalten nur Status und Belegnummer.' },
  'es-ES': { unread:'Nuevo resultado', prerequisites:'Requisitos previos verificados', policy:'Solo se aceptan solicitudes de remitentes permitidos. Puedes responder o autorizar el trabajo. Los recibos automáticos solo incluyen el estado y el identificador.' },
  'fr-FR': { unread:'Nouveau résultat', prerequisites:'Travaux préalables vérifiés', policy:'Seules les personnes autorisées peuvent envoyer une demande. Vous pouvez répondre ou approuver le travail. Les reçus automatiques indiquent uniquement le statut et le numéro de reçu.' },
  'ja-JP': { unread:'新しい結果', prerequisites:'検証済みの先行作業', policy:'許可した送信者からの依頼のみ受け取ります。直接返信するか、作業を承認できます。自動通知には検証状況と受付番号のみが含まれます。' },
  'ko-KR': { unread:'새 결과', prerequisites:'검증된 선행 작업', policy:'허용된 발신자의 요청만 받습니다. 직접 답장하거나 작업을 승인할 수 있습니다. 자동 알림에는 검증 상태와 접수 번호만 포함됩니다.' },
  'pt-BR': { unread:'Novo resultado', prerequisites:'Pré-requisitos verificados', policy:'Apenas remetentes autorizados podem fazer solicitações. Responda diretamente ou aprove o trabalho. Os recibos automáticos incluem apenas o status e o número do recibo.' },
  'ru-RU': { unread:'Новый результат', prerequisites:'Проверенные предшествующие работы', policy:'Принимаются запросы только от разрешённых отправителей. Можно ответить напрямую или одобрить работу. Автоматические квитанции содержат только статус и номер.' },
} satisfies Record<RedevenLocale, Record<'unread'|'prerequisites'|'policy',string>>;

export const editDocument = {'en-US':'Edit document','zh-CN':'编辑文档','zh-TW':'編輯文件','de-DE':'Dokument bearbeiten','es-ES':'Editar documento','fr-FR':'Modifier le document','ja-JP':'ドキュメントを編集','ko-KR':'문서 편집','pt-BR':'Editar documento','ru-RU':'Изменить документ'} satisfies Record<RedevenLocale,string>;

type Labels = Record<'builtin'|'rediScope'|'agentDefault'|'modelAlias'|'agyError'|'claudeError'|'searchModels'|'modelsFailed'|'modelsEmpty'|'instruction'|'worker'|'limits'|'prefer'|'fixed'|'alternative'|'concurrent'|'starts'|'limit'|'review'|'apply'|'applied'|'blocked'|'unknown'|'remove'|'reply'|'send'|'receipts'|'grant'|'revoke'|'until'|'saveError',string>;

export const projectExecution = {
  'zh-CN': {
    instruction:'按描述选择', worker:'任务 Worker Agent', limits:'运行限额',
    builtin:'内置', rediScope:'Redi 仅使用委派时指定的资源。指定工作目录后，可在沙箱中编辑文件、运行命令。',
    agentDefault:'Agent 默认模型', modelAlias:'模型名或别名', searchModels:'搜索模型', modelsFailed:'无法获取模型列表', modelsEmpty:'此 Agent 未返回模型',
    agyError:'无法获取模型。请检查模型配置，并在终端运行 agy models。', claudeError:'无法获取模型。请检查 Node.js 和 Claude Code 登录状态。',
    prefer:'优先使用',fixed:'固定使用',alternative:'首选不可用，改用备选',concurrent:'同时运行',starts:'每 24 小时启动次数（0 不限）',limit:'已达并发或启动上限，稍后再试。',
    review:'查看授权范围',apply:'应用到原仓库',applied:'已应用，未暂存或提交。',blocked:'请确认原仓库干净、基准未变，且副本仍与验收结果一致。',unknown:'写入结果未确认。请检查原仓库，勿重复应用。',remove:'从项目移除？角色将无法再通过资料库读取它。',
    reply:'直接答复',send:'发送到原讨论',receipts:'新请求验收后，只在原处发送状态和回执号。不自动执行工作。',grant:'允许自动回执 7 天',revoke:'撤销授权',until:'自动回执截止',saveError:'未保存。请检查当前版本，复制草稿后重新打开。',
  },
  'zh-TW': {
    instruction:'依描述選擇', worker:'任務 Worker Agent', limits:'執行上限',
    builtin:'內建', rediScope:'Redi 僅使用委派時指定的資源。指定工作目錄後，可在沙箱中編輯檔案、執行指令。',
    agentDefault:'Agent 預設模型', modelAlias:'模型名稱或別名', searchModels:'搜尋模型', modelsFailed:'無法取得模型清單', modelsEmpty:'此 Agent 未傳回模型',
    agyError:'無法取得模型。請檢查模型設定，並在終端機執行 agy models。', claudeError:'無法取得模型。請檢查 Node.js 和 Claude Code 登入狀態。',
    prefer:'優先使用',fixed:'固定使用',alternative:'首選無法使用，改用備選',concurrent:'同時執行數',starts:'每 24 小時啟動次數（0 不限）',limit:'已達並行或啟動上限，請稍後再試。',
    review:'檢視授權範圍',apply:'套用至原始儲存庫',applied:'已套用，尚未暫存或提交。',blocked:'請確認原始儲存庫沒有變更、基準未變且副本仍符合驗收結果。',unknown:'無法確認寫入結果，請檢查原始儲存庫，勿重複套用。',remove:'從專案移除？角色將無法再透過資料庫讀取此項目。',
    reply:'直接回覆',send:'傳送至原討論串',receipts:'新請求通過驗收後，僅在原處回覆狀態與收據編號。不會自動執行工作。',grant:'允許自動回報 7 天',revoke:'撤銷授權',until:'自動回報截止',saveError:'未儲存。請檢查目前版本，複製草稿後再開啟。',
  },
  'en-US': {
    instruction:'By description', worker:'Task Worker Agent', limits:'Run limits',
    builtin:'Built in', rediScope:'Redi uses the resources selected for the assignment. With a working directory, it can edit files and run commands in a sandbox.',
    agentDefault:'Agent default', modelAlias:'Model name or alias', searchModels:'Search models', modelsFailed:'Could not load models', modelsEmpty:'This Agent returned no models',
    agyError:'Could not load models. Check your model settings and run agy models in a terminal.', claudeError:'Could not load models. Check Node.js and Claude Code sign-in.',
    prefer:'Prefer',fixed:'Only',alternative:'Preferred Worker unavailable',concurrent:'Concurrent runs',starts:'Starts per 24 hours (0 for unlimited)',limit:'Run or start limit reached. Try again later.',
    review:'Review permissions',apply:'Apply to original repository',applied:'Applied without staging or committing.',blocked:'Check for local changes, a different base or changes to the reviewed copy.',unknown:'Write unconfirmed. Inspect the repository before taking further action.',remove:'Remove from this project? Roles will lose access through project materials.',
    reply:'Reply directly',send:'Send to original thread',receipts:'For new requests, send only the status and receipt ID after verification. Does not start work.',grant:'Allow automatic receipts for 7 days',revoke:'Revoke access',until:'Automatic receipts until',saveError:'Not saved. Check the current version and copy your draft before reopening.',
  },
  'de-DE': {
    instruction:'Nach Beschreibung', worker:'Worker', limits:'Ausführungslimits',
    builtin:'Integriert', rediScope:'Redi verwendet die zugewiesenen Ressourcen. Mit Arbeitsverzeichnis kann Redi in einer Sandbox Dateien bearbeiten und Befehle ausführen.',
    agentDefault:'Agentenstandard', modelAlias:'Modellname oder Alias', searchModels:'Modelle suchen', modelsFailed:'Modelle konnten nicht geladen werden', modelsEmpty:'Dieser Agent hat keine Modelle gemeldet',
    agyError:'Modelle konnten nicht geladen werden. Prüfe die Modelleinstellungen und führe agy models im Terminal aus.', claudeError:'Modelle konnten nicht geladen werden. Node.js und die Anmeldung bei Claude Code prüfen.',
    prefer:'Bevorzugt',fixed:'Nur',alternative:'Bevorzugter Worker nicht verfügbar',concurrent:'Gleichzeitige Läufe',starts:'Starts pro 24 Stunden (0 = unbegrenzt)',limit:'Limit erreicht. Versuche es später erneut.',
    review:'Berechtigungen prüfen',apply:'Auf Original-Repository anwenden',applied:'Angewendet, ohne Staging oder Commit.',blocked:'Prüfe lokale Änderungen, Basis und geprüfte Kopie.',unknown:'Schreibvorgang unbestätigt. Prüfe das Repository vor weiteren Schritten.',remove:'Aus dem Projekt entfernen? Rollen verlieren den Zugriff über die Projektmaterialien.',
    reply:'Direkt antworten',send:'Im ursprünglichen Thread senden',receipts:'Für neue Anfragen nach Prüfung nur Status und Belegnummer senden. Keine automatische Ausführung.',grant:'Automatische Belege für 7 Tage erlauben',revoke:'Zugriff widerrufen',until:'Automatische Belege bis',saveError:'Nicht gespeichert. Version prüfen und Entwurf vor dem erneuten Öffnen kopieren.',
  },
  'es-ES': {
    instruction:'Por descripción', worker:'Worker', limits:'Límites de ejecución',
    builtin:'Integrado', rediScope:'Redi usa los recursos asignados. Si se indica un directorio, puede editar archivos y ejecutar comandos en un entorno aislado.',
    agentDefault:'Predeterminado del agente', modelAlias:'Nombre o alias del modelo', searchModels:'Buscar modelos', modelsFailed:'No se pudieron cargar los modelos', modelsEmpty:'Este agente no devolvió modelos',
    agyError:'No se pudieron cargar los modelos. Revisa la configuración y ejecuta agy models en una terminal.', claudeError:'No se pudieron cargar los modelos. Comprueba Node.js y el inicio de sesión en Claude Code.',
    prefer:'Preferir',fixed:'Solo',alternative:'Worker preferido no disponible',concurrent:'Ejecuciones simultáneas',starts:'Inicios en 24 horas (0 sin límite)',limit:'Límite alcanzado. Inténtalo más tarde.',
    review:'Revisar permisos',apply:'Aplicar al repositorio original',applied:'Aplicado sin preparar ni confirmar cambios.',blocked:'Comprueba los cambios locales, la base y la copia revisada.',unknown:'Escritura sin confirmar. Revisa el repositorio antes de continuar.',remove:'¿Quitar del proyecto? Los roles perderán el acceso desde los materiales.',
    reply:'Responder directamente',send:'Enviar al hilo original',receipts:'Para solicitudes nuevas, enviar solo el estado y el identificador tras verificar. No inicia trabajos.',grant:'Permitir recibos automáticos durante 7 días',revoke:'Revocar acceso',until:'Recibos automáticos hasta',saveError:'No se guardó. Revisa la versión y copia el borrador antes de volver a abrirlo.',
  },
  'fr-FR': {
    instruction:'Par description', worker:'Worker', limits:'Limites d’exécution',
    builtin:'Intégré', rediScope:'Redi utilise les ressources attribuées. Avec un répertoire de travail, il peut modifier des fichiers et exécuter des commandes dans un bac à sable.',
    agentDefault:'Par défaut de l’agent', modelAlias:'Nom ou alias du modèle', searchModels:'Rechercher un modèle', modelsFailed:'Impossible de charger les modèles', modelsEmpty:'Cet agent n’a renvoyé aucun modèle',
    agyError:'Chargement impossible. Vérifiez les paramètres des modèles et lancez agy models dans un terminal.', claudeError:'Chargement impossible. Vérifiez Node.js et la connexion à Claude Code.',
    prefer:'Préférer',fixed:'Uniquement',alternative:'Worker préféré indisponible',concurrent:'Exécutions simultanées',starts:'Démarrages par 24 h (0 sans limite)',limit:'Limite atteinte. Réessayez plus tard.',
    review:'Vérifier les autorisations',apply:'Appliquer au dépôt d’origine',applied:'Appliqué sans indexation ni commit.',blocked:'Vérifiez les changements locaux, la base et la copie validée.',unknown:'Écriture non confirmée. Vérifiez le dépôt avant de continuer.',remove:'Retirer du projet ? Les rôles perdront l’accès via les documents du projet.',
    reply:'Répondre directement',send:'Envoyer dans le fil d’origine',receipts:'Pour les nouvelles demandes, envoyer uniquement le statut et le numéro du reçu après validation. Aucun travail lancé.',grant:'Autoriser les reçus automatiques pendant 7 jours',revoke:'Révoquer l’accès',until:'Reçus automatiques jusqu’au',saveError:'Non enregistré. Vérifiez la version et copiez votre brouillon avant de rouvrir.',
  },
  'ja-JP': {
    instruction:'説明に従う', worker:'Worker', limits:'実行上限',
    builtin:'内蔵', rediScope:'Redi は委任時に指定したリソースを使います。作業ディレクトリがあれば、サンドボックス内でファイル編集やコマンド実行ができます。',
    agentDefault:'エージェントの既定モデル', modelAlias:'モデル名またはエイリアス', searchModels:'モデルを検索', modelsFailed:'モデルを取得できませんでした', modelsEmpty:'このエージェントはモデルを返しませんでした',
    agyError:'モデルを取得できません。モデル設定を確認し、ターミナルで agy models を実行してください。', claudeError:'モデルを取得できません。Node.js と Claude Code のログイン状態を確認してください。',
    prefer:'優先',fixed:'指定のみ',alternative:'優先 Worker を利用できません',concurrent:'同時実行数',starts:'24 時間の起動回数（0 は無制限）',limit:'実行上限に達しました。後で再試行してください。',
    review:'権限を確認',apply:'元のリポジトリに適用',applied:'ステージングやコミットをせずに適用しました。',blocked:'ローカルの変更、基準コミット、確認済みのコピーを確認してください。',unknown:'書き込み未確認です。続行する前にリポジトリを確認してください。',remove:'プロジェクトから削除しますか？ ロールはプロジェクト資料から参照できなくなります。',
    reply:'直接返信',send:'元のスレッドに送信',receipts:'新しい依頼の検証後に、状態と受付番号のみを送信します。作業は開始しません。',grant:'7 日間自動通知を許可',revoke:'許可を取り消す',until:'自動通知の期限',saveError:'保存できませんでした。バージョンを確認し、下書きをコピーしてから開き直してください。',
  },
  'ko-KR': {
    instruction:'설명에 따라 선택', worker:'Worker', limits:'실행 한도',
    builtin:'내장', rediScope:'Redi는 위임 시 지정한 리소스를 사용합니다. 작업 디렉터리가 있으면 샌드박스에서 파일을 편집하고 명령을 실행할 수 있습니다.',
    agentDefault:'에이전트 기본 모델', modelAlias:'모델 이름 또는 별칭', searchModels:'모델 검색', modelsFailed:'모델을 불러올 수 없습니다', modelsEmpty:'이 에이전트가 반환한 모델이 없습니다',
    agyError:'모델을 가져올 수 없습니다. 모델 설정을 확인하고 터미널에서 agy models 명령을 실행하세요.', claudeError:'모델을 가져올 수 없습니다. Node.js와 Claude Code 로그인 상태를 확인하세요.',
    prefer:'우선 사용',fixed:'지정한 항목만',alternative:'선호하는 Worker를 사용할 수 없음',concurrent:'동시 실행 수',starts:'24시간당 시작 횟수(0은 무제한)',limit:'실행 한도에 도달했습니다. 나중에 다시 시도하세요.',
    review:'권한 확인',apply:'원본 저장소에 적용',applied:'스테이징 또는 커밋 없이 적용했습니다.',blocked:'로컬 변경 사항과 기준 커밋, 검토한 복사본을 확인하세요.',unknown:'쓰기 결과가 확인되지 않았습니다. 계속하기 전에 저장소를 확인하세요.',remove:'프로젝트에서 삭제할까요? 역할이 프로젝트 자료를 통해 읽을 수 없게 됩니다.',
    reply:'직접 답장',send:'원래 스레드에 보내기',receipts:'새 요청은 검증 후 상태 및 확인 번호만 보냅니다. 작업을 자동으로 시작하지 않습니다.',grant:'7일 동안 자동 알림 허용',revoke:'권한 취소',until:'자동 알림 기한',saveError:'저장하지 못했습니다. 버전을 확인하고 초안을 복사한 다음 다시 여세요.',
  },
  'pt-BR': {
    instruction:'Por descrição', worker:'Worker', limits:'Limites de execução',
    builtin:'Integrado', rediScope:'O Redi usa os recursos atribuídos. Com um diretório de trabalho, pode editar arquivos e executar comandos em um ambiente isolado.',
    agentDefault:'Padrão do agente', modelAlias:'Nome ou alias do modelo', searchModels:'Buscar modelos', modelsFailed:'Não foi possível carregar os modelos', modelsEmpty:'O agente não retornou modelos',
    agyError:'Não foi possível carregar os modelos. Verifique as configurações e execute agy models em um terminal.', claudeError:'Não foi possível carregar os modelos. Verifique o Node.js e o login no Claude Code.',
    prefer:'Preferir',fixed:'Apenas',alternative:'Worker preferido indisponível',concurrent:'Execuções simultâneas',starts:'Inícios em 24 horas (0 sem limite)',limit:'Limite atingido. Tente novamente mais tarde.',
    review:'Revisar permissões',apply:'Aplicar ao repositório original',applied:'Aplicado sem preparar nem confirmar alterações.',blocked:'Verifique as alterações locais, a base e a cópia revisada.',unknown:'Gravação não confirmada. Verifique o repositório antes de continuar.',remove:'Remover deste projeto? As funções perderão o acesso pelos materiais do projeto.',
    reply:'Responder diretamente',send:'Enviar na conversa original',receipts:'Em novas solicitações, enviar apenas o status e o número do recibo após a verificação. Não inicia tarefas.',grant:'Permitir recibos automáticos por 7 dias',revoke:'Revogar acesso',until:'Recibos automáticos até',saveError:'Não foi possível salvar. Verifique a versão e copie o rascunho antes de reabrir.',
  },
  'ru-RU': {
    instruction:'По описанию', worker:'Исполнитель', limits:'Лимиты запусков',
    builtin:'Встроенный', rediScope:'Redi использует назначенные ресурсы. Если указана рабочая папка, в песочнице можно редактировать файлы и выполнять команды.',
    agentDefault:'По умолчанию у агента', modelAlias:'Название модели или псевдоним', searchModels:'Поиск моделей', modelsFailed:'Не удалось загрузить модели', modelsEmpty:'Агент не вернул моделей',
    agyError:'Не удалось загрузить модели. Проверьте настройки моделей и выполните agy models в терминале.', claudeError:'Не удалось загрузить модели. Проверьте Node.js и вход в Claude Code.',
    prefer:'Предпочитать',fixed:'Только',alternative:'Предпочтительный Worker недоступен',concurrent:'Одновременные запуски',starts:'Запусков за 24 часа (0 — без ограничений)',limit:'Достигнут лимит запусков. Повторите попытку позже.',
    review:'Проверить разрешения',apply:'Применить к исходному репозиторию',applied:'Применено без добавления в индекс и коммита.',blocked:'Проверьте локальные изменения, базовый коммит и проверенную копию.',unknown:'Запись не подтверждена. Проверьте репозиторий перед продолжением.',remove:'Убрать из проекта? Роли потеряют доступ через материалы проекта.',
    reply:'Ответить напрямую',send:'Отправить в исходную ветку',receipts:'Для новых запросов после проверки отправляется только статус и номер квитанции. Работа не запускается.',grant:'Разрешить автоответы на 7 дней',revoke:'Отозвать доступ',until:'Автоответы до',saveError:'Не сохранено. Проверьте версию и скопируйте черновик перед повторным открытием.',
  },
} satisfies Record<RedevenLocale,Labels>;

export const roleModelText = {
  'en-US': {models: "Models and execution", capabilities: "Capabilities", expand: "Expand editor", restore: "Restore layout", title: "Roles and models", chat: "Chat model", agent: "Worker agent", worker: "Execution model", choose: "Choose a model", select: "Choose a Worker", none: "No Worker", message: "Next message", tasks: "New tasks only", changed: "The new agent is available in new conversations.", change: "Change Worker agent", current: "Use the current model", unlock: "Unlock Worker for each role"},
  'zh-CN': {models: "模型与执行", capabilities: "扩展能力", expand: "展开编辑", restore: "恢复布局", title: "角色与模型", chat: "对话模型", agent: "Worker Agent", worker: "执行模型", choose: "选择模型", select: "选择 Worker", none: "不使用 Worker", message: "下一条消息起生效", tasks: "仅用于新任务", changed: "更换 Agent 后，请在新对话中使用。", change: "更换 Worker Agent", current: "使用当前模型", unlock: "解除项目锁定，允许按角色选择 Worker"},
  'zh-TW': {models: "模型與執行", capabilities: "擴充功能", expand: "展開編輯器", restore: "還原版面配置", title: "角色與模型", chat: "對話模型", agent: "Worker 代理程式", worker: "執行模型", choose: "選擇模型", select: "選擇 Worker", none: "不使用 Worker", message: "從下一則訊息起套用", tasks: "僅用於新任務", changed: "更換代理程式後，請在新對話中使用。", change: "更換 Worker 代理程式", current: "使用目前的模型", unlock: "解除專案鎖定，允許各角色選擇 Worker"},
  'de-DE': {models: "Modelle und Ausführung", capabilities: "Funktionen", expand: "Editor vergrößern", restore: "Layout wiederherstellen", title: "Rollen und Modelle", chat: "Chatmodell", agent: "Worker-Agent", worker: "Ausführungsmodell", choose: "Modell auswählen", select: "Worker auswählen", none: "Kein Worker", message: "Ab der nächsten Nachricht", tasks: "Nur für neue Aufgaben", changed: "Der neue Agent ist in neuen Unterhaltungen verfügbar.", change: "Worker-Agent wechseln", current: "Aktuelles Modell verwenden", unlock: "Worker-Auswahl pro Rolle freigeben"},
  'es-ES': {models: "Modelos y ejecución", capabilities: "Capacidades", expand: "Ampliar editor", restore: "Restaurar diseño", title: "Roles y modelos", chat: "Modelo de chat", agent: "Agente de trabajo", worker: "Modelo de ejecución", choose: "Elegir modelo", select: "Elegir Worker", none: "Sin Worker", message: "Desde el próximo mensaje", tasks: "Solo para tareas nuevas", changed: "El nuevo agente estará disponible en las conversaciones nuevas.", change: "Cambiar agente de trabajo", current: "Usar el modelo actual", unlock: "Permitir elegir el Worker por rol"},
  'fr-FR': {models: "Modèles et exécution", capabilities: "Fonctionnalités", expand: "Agrandir l’éditeur", restore: "Rétablir la disposition", title: "Rôles et modèles", chat: "Modèle de discussion", agent: "Agent de travail", worker: "Modèle d’exécution", choose: "Choisir un modèle", select: "Choisir un Worker", none: "Aucun Worker", message: "Dès le prochain message", tasks: "Nouvelles tâches uniquement", changed: "Le nouvel agent sera disponible dans les nouvelles conversations.", change: "Changer d’agent de travail", current: "Utiliser le modèle actuel", unlock: "Autoriser le choix du Worker par rôle"},
  'ja-JP': {models: "モデルと実行", capabilities: "拡張機能", expand: "エディターを拡大", restore: "レイアウトを元に戻す", title: "ロールとモデル", chat: "会話モデル", agent: "Worker エージェント", worker: "実行モデル", choose: "モデルを選択", select: "Worker を選択", none: "Worker なし", message: "次のメッセージから適用", tasks: "新しいタスクのみに適用", changed: "変更後のエージェントは新しい会話で利用できます。", change: "Worker エージェントを変更", current: "現在のモデルを使用", unlock: "ロールごとの Worker 選択を許可"},
  'ko-KR': {models: "모델 및 실행", capabilities: "확장 기능", expand: "편집기 확대", restore: "레이아웃 복원", title: "역할 및 모델", chat: "대화 모델", agent: "Worker 에이전트", worker: "실행 모델", choose: "모델 선택", select: "Worker 선택", none: "Worker 사용 안 함", message: "다음 메시지부터 적용", tasks: "새 작업에만 적용", changed: "변경한 에이전트는 새 대화에서 사용할 수 있습니다.", change: "Worker 에이전트 변경", current: "현재 모델 사용", unlock: "역할별 Worker 선택 허용"},
  'pt-BR': {models: "Modelos e execução", capabilities: "Recursos", expand: "Expandir editor", restore: "Restaurar layout", title: "Funções e modelos", chat: "Modelo de conversa", agent: "Agente de trabalho", worker: "Modelo de execução", choose: "Escolher modelo", select: "Escolher Worker", none: "Sem Worker", message: "A partir da próxima mensagem", tasks: "Apenas para novas tarefas", changed: "O novo agente estará disponível em novas conversas.", change: "Alterar agente de trabalho", current: "Usar o modelo atual", unlock: "Permitir a escolha do Worker por função"},
  'ru-RU': {models: "Модели и выполнение", capabilities: "Возможности", expand: "Развернуть редактор", restore: "Восстановить макет", title: "Роли и модели", chat: "Модель чата", agent: "Агент Worker", worker: "Модель выполнения", choose: "Выбрать модель", select: "Выбрать Worker", none: "Без Worker", message: "Со следующего сообщения", tasks: "Только для новых задач", changed: "Новый агент будет доступен в новых беседах.", change: "Сменить агента Worker", current: "Использовать текущую модель", unlock: "Разрешить выбор Worker для каждой роли"},
} satisfies Record<RedevenLocale, Record<'title'|'chat'|'agent'|'worker'|'choose'|'select'|'none'|'message'|'tasks'|'changed'|'change'|'current'|'unlock'|'models'|'capabilities'|'expand'|'restore', string>>;
