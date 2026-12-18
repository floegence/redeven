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
  'en-US': { model: 'Waiting for model', command: 'Running command', verification: 'Independent check', round: 'Round {n}', pending: 'Awaiting receipt', children: 'Subtasks', parent: 'Parent task', report: 'Role report' },
  'zh-CN': { model: '等待模型响应', command: '执行命令', verification: '独立复测', round: '第 {n} 轮', pending: '待角色签收', children: '子项', parent: '主工作项', report: '角色回报' },
  'zh-TW': { model: '等待模型回應', command: '執行指令', verification: '獨立複測', round: '第 {n} 輪', pending: '待角色簽收', children: '子項目', parent: '上層工作項目', report: '角色回報' },
  'de-DE': { model: 'Warte auf Modell', command: 'Befehl läuft', verification: 'Unabhängige Prüfung', round: 'Runde {n}', pending: 'Bestätigung ausstehend', children: 'Teilaufgaben', parent: 'Übergeordnete Aufgabe', report: 'Rollenbericht' },
  'es-ES': { model: 'Esperando al modelo', command: 'Ejecutando comando', verification: 'Prueba independiente', round: 'Ronda {n}', pending: 'Acuse pendiente', children: 'Subtareas', parent: 'Tarea principal', report: 'Informe del rol' },
  'fr-FR': { model: 'Attente du modèle', command: 'Exécution de la commande', verification: 'Test indépendant', round: 'Tour {n}', pending: 'Réception à confirmer', children: 'Sous-tâches', parent: 'Tâche principale', report: 'Rapport du rôle' },
  'ja-JP': { model: 'モデルの応答待ち', command: 'コマンド実行中', verification: '独立した再テスト', round: '第{n}ラウンド', pending: '受領確認待ち', children: 'サブタスク', parent: '親タスク', report: 'ロールの報告' },
  'ko-KR': { model: '모델 응답 대기 중', command: '명령 실행 중', verification: '독립 재검증', round: '{n}차', pending: '수신 확인 대기 중', children: '하위 작업', parent: '상위 작업', report: '역할 보고서' },
  'pt-BR': { model: 'Aguardando o modelo', command: 'Executando comando', verification: 'Teste independente', round: 'Rodada {n}', pending: 'Aguardando confirmação', children: 'Subtarefas', parent: 'Tarefa principal', report: 'Relatório da função' },
  'ru-RU': { model: 'Ожидание модели', command: 'Выполнение команды', verification: 'Независимая проверка', round: 'Раунд {n}', pending: 'Ждёт подтверждения', children: 'Подзадачи', parent: 'Родительская задача', report: 'Отчёт роли' },
} satisfies Record<RedevenLocale, Record<'model' | 'command' | 'verification' | 'round' | 'pending' | 'children' | 'parent' | 'report', string>>;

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

type Labels = Record<'instruction'|'example'|'hint'|'invalidInstruction'|'selectionFailed'|'pinWorker'|'title'|'delegation'|'projectDefault'|'sender'|'worker'|'limits'|'clearOverrides'|'unconfigured'|'excluded'|'auto'|'prefer'|'fixed'|'inherit'|'alternative'|'concurrent'|'starts'|'limit'|'review'|'apply'|'applied'|'blocked'|'unknown'|'remove'|'reply'|'send'|'receipts'|'grant'|'revoke'|'until'|'policy'|'saveError',string>;

export const projectExecution = {
  'zh-CN': {
    title:'任务 Worker 委派', delegation:'管理者可直接委派给 Worker，也可先分配给其他角色。按发起委派的角色选择 Worker，不会改变对话模型。',
    instruction:'按描述选择', example:'例如，界面任务优先用 OpenCode，其他任务用 Codex。', hint:'新任务会额外调用一次当前模型，从已授权且可用的 Worker 中选择。', invalidInstruction:'请输入 1 至 280 个字符的委派策略。', selectionFailed:'未能按描述选出 Worker。请检查策略和可用的 Worker，再重试。', pinWorker:'无人值守任务需要预先固定一个 Worker。',
    projectDefault:'项目默认', sender:'发起角色', worker:'任务 Worker Agent', limits:'运行限额',
    clearOverrides:'保存后，所有角色都只能使用此 Worker，角色各自的委派策略将被清除。', unconfigured:'未启用任务 Worker', excluded:'此角色未启用该 Worker。',
    auto:'自动选择',prefer:'优先使用',fixed:'固定使用',inherit:'跟随项目',alternative:'首选不可用，改用备选',concurrent:'同时运行',starts:'每 24 小时启动次数（0 不限）',limit:'已达并发或启动上限，稍后再试。',
    review:'查看授权范围',apply:'应用到原仓库',applied:'已应用，未暂存或提交。',blocked:'请确认原仓库干净、基准未变，且副本仍与验收结果一致。',unknown:'写入结果未确认。请检查原仓库，勿重复应用。',remove:'从项目移除？角色将无法再通过资料库读取它。',
    reply:'直接答复',send:'发送到原讨论',receipts:'新请求验收后，只在原处发送状态和回执号。不自动执行工作。',grant:'允许自动回执 7 天',revoke:'撤销授权',until:'自动回执截止',policy:'优先使用的 Worker 繁忙或不可用时，可切换到其他已授权的 Worker。固定使用时不会切换。',saveError:'未保存。请检查当前版本，复制草稿后重新打开。',
  },
  'zh-TW': {
    title:'任務 Worker 委派', delegation:'管理者可以直接委派給 Worker，也可以先將任務交給其他角色。系統會依委派角色的設定選擇 Worker，不會變更對話模型。',
    instruction:'依描述選擇', example:'例如，介面任務優先使用 OpenCode，其餘任務使用 Codex。', hint:'新任務會額外呼叫一次目前的模型，從已獲授權且可用的 Worker 中選擇。', invalidInstruction:'請輸入 1 至 280 個字元的委派策略。', selectionFailed:'無法依描述選出 Worker。請檢查策略及可用的 Worker，再試一次。', pinWorker:'無人值守任務需事先指定一個固定的 Worker。',
    projectDefault:'專案預設', sender:'發起角色', worker:'任務 Worker Agent', limits:'執行上限',
    clearOverrides:'儲存後，所有角色都只能使用這個 Worker，並會清除各角色的委派策略。', unconfigured:'未啟用任務 Worker', excluded:'此角色未啟用這個 Worker。',
    auto:'自動選擇',prefer:'優先使用',fixed:'固定使用',inherit:'依專案設定',alternative:'首選無法使用，改用備選',concurrent:'同時執行數',starts:'每 24 小時啟動次數（0 不限）',limit:'已達並行或啟動上限，請稍後再試。',
    review:'檢視授權範圍',apply:'套用至原始儲存庫',applied:'已套用，尚未暫存或提交。',blocked:'請確認原始儲存庫沒有變更、基準未變且副本仍符合驗收結果。',unknown:'無法確認寫入結果，請檢查原始儲存庫，勿重複套用。',remove:'從專案移除？角色將無法再透過資料庫讀取此項目。',
    reply:'直接回覆',send:'傳送至原討論串',receipts:'新請求通過驗收後，僅在原處回覆狀態與收據編號。不會自動執行工作。',grant:'允許自動回報 7 天',revoke:'撤銷授權',until:'自動回報截止',policy:'優先使用的 Worker 忙碌或無法使用時，可改用其他已授權的 Worker。選擇「固定使用」就不會切換。',saveError:'未儲存。請檢查目前版本，複製草稿後再開啟。',
  },
  'en-US': {
    title:'Task Worker delegation', delegation:'The manager can delegate directly or assign a specialist. Each role uses its own Worker settings. Chat models stay the same.',
    instruction:'By description', example:'For example, prefer OpenCode for UI tasks and use Codex for everything else.', hint:'New tasks make one extra call to the current model to choose an available, authorized Worker.', invalidInstruction:'Enter a routing policy of 1–280 characters.', selectionFailed:'No Worker selected. Check the policy and available Workers, then try again.', pinWorker:'Choose one fixed Worker for unattended tasks.',
    projectDefault:'Project default', sender:'Delegating role', worker:'Task Worker Agent', limits:'Run limits',
    clearOverrides:'Saving will restrict all roles to this Worker and remove individual preferences.', unconfigured:'No development Worker configured', excluded:'This role does not have this Worker enabled.',
    auto:'Automatic',prefer:'Prefer',fixed:'Only',inherit:'Project default',alternative:'Preferred Worker unavailable',concurrent:'Concurrent runs',starts:'Starts per 24 hours (0 for unlimited)',limit:'Run or start limit reached. Try again later.',
    review:'Review permissions',apply:'Apply to original repository',applied:'Applied without staging or committing.',blocked:'Check for local changes, a different base or changes to the reviewed copy.',unknown:'Write unconfirmed. Inspect the repository before taking further action.',remove:'Remove from this project? Roles will lose access through project materials.',
    reply:'Reply directly',send:'Send to original thread',receipts:'For new requests, send only the status and receipt ID after verification. Does not start work.',grant:'Allow automatic receipts for 7 days',revoke:'Revoke access',until:'Automatic receipts until',policy:'A busy or unavailable preferred Worker can be replaced by another authorized Worker. Select “Only” to prevent switching.',saveError:'Not saved. Check the current version and copy your draft before reopening.',
  },
  'de-DE': {
    title:'Entwicklungsaufgaben', delegation:'Die Projektleitung kann direkt delegieren oder Aufgaben einer anderen Rolle zuweisen. Die delegierende Rolle bestimmt den Worker. Das Chatmodell bleibt unverändert.',
    instruction:'Nach Beschreibung', example:'Zum Beispiel OpenCode für die Oberfläche bevorzugen, sonst Codex verwenden.', hint:'Bei neuen Aufgaben wählt ein zusätzlicher Aufruf des aktuellen Modells einen verfügbaren, zugelassenen Worker aus.', invalidInstruction:'Beschreibe die Regel in 1 bis 280 Zeichen.', selectionFailed:'Kein Worker ausgewählt. Prüfe die Regel und die verfügbaren Worker und versuche es erneut.', pinWorker:'Wähle für unbeaufsichtigte Aufgaben einen festen Worker.',
    projectDefault:'Projektstandard', sender:'Delegierende Rolle', worker:'Worker', limits:'Ausführungslimits',
    clearOverrides:'Beim Speichern werden alle Rollen auf diesen Worker beschränkt und individuelle Einstellungen gelöscht.', unconfigured:'Kein Entwicklungs-Worker eingerichtet', excluded:'Für diese Rolle ist dieser Worker nicht aktiviert.',
    auto:'Automatisch',prefer:'Bevorzugt',fixed:'Nur',inherit:'Projektstandard',alternative:'Bevorzugter Worker nicht verfügbar',concurrent:'Gleichzeitige Läufe',starts:'Starts pro 24 Stunden (0 = unbegrenzt)',limit:'Limit erreicht. Versuche es später erneut.',
    review:'Berechtigungen prüfen',apply:'Auf Original-Repository anwenden',applied:'Angewendet, ohne Staging oder Commit.',blocked:'Prüfe lokale Änderungen, Basis und geprüfte Kopie.',unknown:'Schreibvorgang unbestätigt. Prüfe das Repository vor weiteren Schritten.',remove:'Aus dem Projekt entfernen? Rollen verlieren den Zugriff über die Projektmaterialien.',
    reply:'Direkt antworten',send:'Im ursprünglichen Thread senden',receipts:'Für neue Anfragen nach Prüfung nur Status und Belegnummer senden. Keine automatische Ausführung.',grant:'Automatische Belege für 7 Tage erlauben',revoke:'Zugriff widerrufen',until:'Automatische Belege bis',policy:'Ist der bevorzugte Worker belegt oder nicht verfügbar, kann ein anderer autorisierter Worker übernehmen. „Nur“ verhindert den Wechsel.',saveError:'Nicht gespeichert. Version prüfen und Entwurf vor dem erneuten Öffnen kopieren.',
  },
  'es-ES': {
    title:'Tareas de desarrollo', delegation:'El responsable puede delegar directamente o asignar el trabajo a otro rol. El rol que delega elige el Worker. El modelo del chat no cambia.',
    instruction:'Por descripción', example:'Por ejemplo, usa OpenCode de preferencia para la interfaz y Codex para lo demás.', hint:'Cada tarea nueva hace una consulta adicional al modelo actual para elegir un Worker disponible y autorizado.', invalidInstruction:'Describe la regla en 1 a 280 caracteres.', selectionFailed:'No se eligió ningún Worker. Revisa la regla y los Workers disponibles e inténtalo de nuevo.', pinWorker:'Elige un Worker fijo para las tareas sin supervisión.',
    projectDefault:'Valor del proyecto', sender:'Rol que delega', worker:'Worker', limits:'Límites de ejecución',
    clearOverrides:'Al guardar, todos los roles solo podrán usar este Worker y se borrarán las preferencias individuales.', unconfigured:'Sin Worker de desarrollo', excluded:'Este rol no tiene habilitado ese Worker.',
    auto:'Automático',prefer:'Preferir',fixed:'Solo',inherit:'Usar valor del proyecto',alternative:'Worker preferido no disponible',concurrent:'Ejecuciones simultáneas',starts:'Inicios en 24 horas (0 sin límite)',limit:'Límite alcanzado. Inténtalo más tarde.',
    review:'Revisar permisos',apply:'Aplicar al repositorio original',applied:'Aplicado sin preparar ni confirmar cambios.',blocked:'Comprueba los cambios locales, la base y la copia revisada.',unknown:'Escritura sin confirmar. Revisa el repositorio antes de continuar.',remove:'¿Quitar del proyecto? Los roles perderán el acceso desde los materiales.',
    reply:'Responder directamente',send:'Enviar al hilo original',receipts:'Para solicitudes nuevas, enviar solo el estado y el identificador tras verificar. No inicia trabajos.',grant:'Permitir recibos automáticos durante 7 días',revoke:'Revocar acceso',until:'Recibos automáticos hasta',policy:'Si el Worker preferido está ocupado o no está disponible, se puede usar otro autorizado. La opción exclusiva impide el cambio.',saveError:'No se guardó. Revisa la versión y copia el borrador antes de volver a abrirlo.',
  },
  'fr-FR': {
    title:'Tâches de développement', delegation:'Le responsable peut déléguer directement ou confier la tâche à un autre rôle. Le rôle qui délègue choisit le Worker. Le modèle de conversation reste inchangé.',
    instruction:'Par description', example:'Par exemple, privilégier OpenCode pour l’interface et utiliser Codex pour le reste.', hint:'Pour chaque nouvelle tâche, un appel supplémentaire au modèle actuel sélectionne un Worker disponible et autorisé.', invalidInstruction:'Décrivez la règle en 1 à 280 caractères.', selectionFailed:'Aucun Worker sélectionné. Vérifiez la règle et les Workers disponibles, puis réessayez.', pinWorker:'Choisissez un Worker fixe pour les tâches sans surveillance.',
    projectDefault:'Par défaut', sender:'Rôle qui délègue', worker:'Worker', limits:'Limites d’exécution',
    clearOverrides:'L’enregistrement limitera tous les rôles à ce Worker et effacera les préférences individuelles.', unconfigured:'Aucun Worker de développement configuré', excluded:'Ce Worker n’est pas activé pour ce rôle.',
    auto:'Automatique',prefer:'Préférer',fixed:'Uniquement',inherit:'Par défaut du projet',alternative:'Worker préféré indisponible',concurrent:'Exécutions simultanées',starts:'Démarrages par 24 h (0 sans limite)',limit:'Limite atteinte. Réessayez plus tard.',
    review:'Vérifier les autorisations',apply:'Appliquer au dépôt d’origine',applied:'Appliqué sans indexation ni commit.',blocked:'Vérifiez les changements locaux, la base et la copie validée.',unknown:'Écriture non confirmée. Vérifiez le dépôt avant de continuer.',remove:'Retirer du projet ? Les rôles perdront l’accès via les documents du projet.',
    reply:'Répondre directement',send:'Envoyer dans le fil d’origine',receipts:'Pour les nouvelles demandes, envoyer uniquement le statut et le numéro du reçu après validation. Aucun travail lancé.',grant:'Autoriser les reçus automatiques pendant 7 jours',revoke:'Révoquer l’accès',until:'Reçus automatiques jusqu’au',policy:'Si le Worker préféré est occupé ou indisponible, un autre Worker autorisé peut prendre le relais. Le mode exclusif empêche ce changement.',saveError:'Non enregistré. Vérifiez la version et copiez votre brouillon avant de rouvrir.',
  },
  'ja-JP': {
    title:'開発タスクの委任', delegation:'管理者は直接委任することも、ほかのロールにタスクを割り当てることもできます。委任するロールの設定で Worker が決まります。チャットのモデルは変わりません。',
    instruction:'説明に従う', example:'例として、UI のタスクは OpenCode を優先し、ほかは Codex を使う。', hint:'新規タスクでは現在のモデルを追加で 1 回呼び出し、許可済みで利用可能な Worker から選びます。', invalidInstruction:'選択ルールを 1～280 文字で入力してください。', selectionFailed:'Worker を選べませんでした。ルールと利用可能な Worker を確認して再試行してください。', pinWorker:'無人実行のタスクには固定の Worker を指定してください。',
    projectDefault:'プロジェクト既定', sender:'委任するロール', worker:'Worker', limits:'実行上限',
    clearOverrides:'保存すると全ロールがこの Worker のみに制限され、ロールごとの設定は削除されます。', unconfigured:'開発用 Worker が未設定', excluded:'このロールではこの Worker が有効になっていません。',
    auto:'自動選択',prefer:'優先',fixed:'指定のみ',inherit:'プロジェクトの設定を使用',alternative:'優先 Worker を利用できません',concurrent:'同時実行数',starts:'24 時間の起動回数（0 は無制限）',limit:'実行上限に達しました。後で再試行してください。',
    review:'権限を確認',apply:'元のリポジトリに適用',applied:'ステージングやコミットをせずに適用しました。',blocked:'ローカルの変更、基準コミット、確認済みのコピーを確認してください。',unknown:'書き込み未確認です。続行する前にリポジトリを確認してください。',remove:'プロジェクトから削除しますか？ ロールはプロジェクト資料から参照できなくなります。',
    reply:'直接返信',send:'元のスレッドに送信',receipts:'新しい依頼の検証後に、状態と受付番号のみを送信します。作業は開始しません。',grant:'7 日間自動通知を許可',revoke:'許可を取り消す',until:'自動通知の期限',policy:'優先した Worker が使用中または利用できない場合、許可されたほかの Worker に切り替えます。固定すると切り替わりません。',saveError:'保存できませんでした。バージョンを確認し、下書きをコピーしてから開き直してください。',
  },
  'ko-KR': {
    title:'개발 작업 위임', delegation:'관리자는 직접 위임하거나 다른 역할에 작업을 배정할 수 있습니다. 위임하는 역할의 설정에 따라 Worker가 결정됩니다. 채팅 모델은 바뀌지 않습니다.',
    instruction:'설명에 따라 선택', example:'예를 들어 UI 작업에는 OpenCode를 우선 사용하고 나머지는 Codex를 사용하세요.', hint:'새 작업마다 현재 모델을 한 번 더 호출해 사용 가능하고 승인된 Worker 중에서 선택합니다.', invalidInstruction:'선택 규칙을 1~280자로 입력하세요.', selectionFailed:'Worker를 선택하지 못했습니다. 규칙과 사용 가능한 Worker를 확인한 후 다시 시도하세요.', pinWorker:'무인 작업에 사용할 Worker 하나를 고정하세요.',
    projectDefault:'프로젝트 기본값', sender:'위임하는 역할', worker:'Worker', limits:'실행 한도',
    clearOverrides:'저장하면 모든 역할이 이 Worker만 사용하도록 제한되고 역할별 설정이 삭제됩니다.', unconfigured:'개발용 Worker 미설정', excluded:'이 역할에는 해당 Worker가 활성화되어 있지 않습니다.',
    auto:'자동 선택',prefer:'우선 사용',fixed:'지정한 항목만',inherit:'프로젝트 기본값',alternative:'선호하는 Worker를 사용할 수 없음',concurrent:'동시 실행 수',starts:'24시간당 시작 횟수(0은 무제한)',limit:'실행 한도에 도달했습니다. 나중에 다시 시도하세요.',
    review:'권한 확인',apply:'원본 저장소에 적용',applied:'스테이징 또는 커밋 없이 적용했습니다.',blocked:'로컬 변경 사항과 기준 커밋, 검토한 복사본을 확인하세요.',unknown:'쓰기 결과가 확인되지 않았습니다. 계속하기 전에 저장소를 확인하세요.',remove:'프로젝트에서 삭제할까요? 역할이 프로젝트 자료를 통해 읽을 수 없게 됩니다.',
    reply:'직접 답장',send:'원래 스레드에 보내기',receipts:'새 요청은 검증 후 상태 및 확인 번호만 보냅니다. 작업을 자동으로 시작하지 않습니다.',grant:'7일 동안 자동 알림 허용',revoke:'권한 취소',until:'자동 알림 기한',policy:'선호하는 Worker가 바쁘거나 사용할 수 없으면 허용된 다른 Worker를 사용할 수 있습니다. 고정하면 다른 Worker로 전환하지 않습니다.',saveError:'저장하지 못했습니다. 버전을 확인하고 초안을 복사한 다음 다시 여세요.',
  },
  'pt-BR': {
    title:'Tarefas de desenvolvimento', delegation:'O gerente pode delegar diretamente ou atribuir a tarefa a outra função. A função que delega escolhe o Worker. O modelo da conversa permanece o mesmo.',
    instruction:'Por descrição', example:'Por exemplo, prefira o OpenCode para a interface e use o Codex para as demais tarefas.', hint:'Cada nova tarefa faz uma chamada extra ao modelo atual para escolher um Worker autorizado e disponível.', invalidInstruction:'Descreva a regra em 1 a 280 caracteres.', selectionFailed:'Nenhum Worker selecionado. Confira a regra e os Workers disponíveis e tente novamente.', pinWorker:'Escolha um Worker fixo para tarefas sem supervisão.',
    projectDefault:'Padrão do projeto', sender:'Função que delega', worker:'Worker', limits:'Limites de execução',
    clearOverrides:'Ao salvar, todas as funções ficarão restritas a este Worker e as preferências individuais serão removidas.', unconfigured:'Nenhum Worker de desenvolvimento configurado', excluded:'Este Worker não está habilitado para a função.',
    auto:'Automático',prefer:'Preferir',fixed:'Apenas',inherit:'Padrão do projeto',alternative:'Worker preferido indisponível',concurrent:'Execuções simultâneas',starts:'Inícios em 24 horas (0 sem limite)',limit:'Limite atingido. Tente novamente mais tarde.',
    review:'Revisar permissões',apply:'Aplicar ao repositório original',applied:'Aplicado sem preparar nem confirmar alterações.',blocked:'Verifique as alterações locais, a base e a cópia revisada.',unknown:'Gravação não confirmada. Verifique o repositório antes de continuar.',remove:'Remover deste projeto? As funções perderão o acesso pelos materiais do projeto.',
    reply:'Responder diretamente',send:'Enviar na conversa original',receipts:'Em novas solicitações, enviar apenas o status e o número do recibo após a verificação. Não inicia tarefas.',grant:'Permitir recibos automáticos por 7 dias',revoke:'Revogar acesso',until:'Recibos automáticos até',policy:'Se o Worker preferido estiver ocupado ou indisponível, outro autorizado poderá assumir a tarefa. O modo exclusivo impede a troca.',saveError:'Não foi possível salvar. Verifique a versão e copie o rascunho antes de reabrir.',
  },
  'ru-RU': {
    title:'Задачи разработки', delegation:'Руководитель может делегировать задачу напрямую или поручить её другой роли. Выбор исполнителя зависит от роли, которая делегирует работу. Модель чата не меняется.',
    instruction:'По описанию', example:'Например, для интерфейса предпочитай OpenCode, для остальных задач используй Codex.', hint:'Для новой задачи текущая модель получает дополнительный запрос на выбор доступного и разрешённого исполнителя.', invalidInstruction:'Введите правило выбора длиной от 1 до 280 символов.', selectionFailed:'Исполнитель не выбран. Проверьте правило и доступных исполнителей, затем повторите попытку.', pinWorker:'Выберите постоянного исполнителя для задач без присмотра.',
    projectDefault:'По умолчанию', sender:'Кто делегирует', worker:'Исполнитель', limits:'Лимиты запусков',
    clearOverrides:'После сохранения всем ролям будет доступен только этот исполнитель. Индивидуальные настройки будут удалены.', unconfigured:'Исполнитель для разработки не настроен', excluded:'Для этой роли исполнитель не включён.',
    auto:'Автоматически',prefer:'Предпочитать',fixed:'Только',inherit:'Настройки проекта',alternative:'Предпочтительный Worker недоступен',concurrent:'Одновременные запуски',starts:'Запусков за 24 часа (0 — без ограничений)',limit:'Достигнут лимит запусков. Повторите попытку позже.',
    review:'Проверить разрешения',apply:'Применить к исходному репозиторию',applied:'Применено без добавления в индекс и коммита.',blocked:'Проверьте локальные изменения, базовый коммит и проверенную копию.',unknown:'Запись не подтверждена. Проверьте репозиторий перед продолжением.',remove:'Убрать из проекта? Роли потеряют доступ через материалы проекта.',
    reply:'Ответить напрямую',send:'Отправить в исходную ветку',receipts:'Для новых запросов после проверки отправляется только статус и номер квитанции. Работа не запускается.',grant:'Разрешить автоответы на 7 дней',revoke:'Отозвать доступ',until:'Автоответы до',policy:'Если предпочтительный исполнитель занят или недоступен, задачу может взять другой разрешённый исполнитель. Строгий выбор исключает замену.',saveError:'Не сохранено. Проверьте версию и скопируйте черновик перед повторным открытием.',
  },
} satisfies Record<RedevenLocale,Labels>;
