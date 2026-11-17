import type { RedevenLocale } from "../i18n";

type Copy = {
  changedElsewhere: string; reviewHelp: string; reviewReady: string; chooseChanges: string;
  saveChanges: string; refreshReview: string; reviewStale: string;
  readOnly: string; reconnecting: string;
};
export const automationActionMessages: Record<RedevenLocale, Copy> = {
  "en-US": {
    changedElsewhere: "Updated elsewhere", reviewHelp: "The saved workflow has changed. Your edits are safe here. Review them together before saving.",
    reviewReady: "These changes can be saved together. Review the result, then save to continue.", chooseChanges: "Both versions changed the same fields. Choose which values to keep below, then save.",
    saveChanges: "Save reviewed changes", refreshReview: "Review latest edits", reviewStale: "You edited the workflow during this review. Refresh the comparison to include your latest edits.",
    readOnly: "View only", reconnecting: "Waiting for connection…",
  },
  "zh-CN": {
    changedElsewhere: "流程有新修改", reviewHelp: "已保存的流程发生了变化，你的修改仍保留在这里。确认合并结果后即可保存。",
    reviewReady: "两边的修改可以一起保留，确认下方内容后保存即可。", chooseChanges: "两边修改了相同的内容。请在下方选择要保留的值，再保存。",
    saveChanges: "确认并保存", refreshReview: "重新查看变更", reviewStale: "查看期间你又修改了流程，请刷新对比以包含最新修改。",
    readOnly: "仅查看", reconnecting: "等待连接…",
  },
  "zh-TW": {
    changedElsewhere: "流程有新修改", reviewHelp: "已儲存的流程已有變更，你的修改仍保留在這裡。確認合併結果後即可儲存。",
    reviewReady: "雙方的修改可以一併保留，確認下方內容後即可儲存。", chooseChanges: "雙方修改了相同的內容。請在下方選擇要保留的值，再儲存。",
    saveChanges: "確認並儲存", refreshReview: "重新檢視變更", reviewStale: "檢視期間你又修改了流程，請重新整理比較內容以納入最新修改。",
    readOnly: "僅供檢視", reconnecting: "等待連線…",
  },
  "ja-JP": {
    changedElsewhere: "別の場所で更新済み", reviewHelp: "保存済みのフローが変更されました。編集中の内容は保持されています。保存前に両方の変更を確認してください。",
    reviewReady: "両方の変更を保存できます。内容を確認して保存してください。", chooseChanges: "同じ項目が変更されています。残す値を選んで保存してください。",
    saveChanges: "確認した変更を保存", refreshReview: "最新の変更を確認", reviewStale: "確認中にフローを編集しました。比較を更新して最新の編集内容を確認してください。",
    readOnly: "閲覧のみ", reconnecting: "接続を待機中…",
  },
  "ko-KR": {
    changedElsewhere: "다른 곳에서 수정됨", reviewHelp: "저장된 워크플로가 변경되었습니다. 현재 수정 내용은 보존되어 있습니다. 두 변경 사항을 검토한 후 저장하세요.",
    reviewReady: "두 변경 사항을 함께 저장할 수 있습니다. 내용을 검토한 후 저장하세요.", chooseChanges: "같은 항목이 수정되었습니다. 아래에서 유지할 값을 선택한 후 저장하세요.",
    saveChanges: "검토한 변경 사항 저장", refreshReview: "최신 수정 내용 검토", reviewStale: "검토 중에 워크플로를 수정했습니다. 비교를 새로 고쳐 최신 내용을 반영하세요.",
    readOnly: "보기 전용", reconnecting: "연결 대기 중…",
  },
  "de-DE": {
    changedElsewhere: "Andernorts geändert", reviewHelp: "Der gespeicherte Workflow wurde geändert. Ihre Bearbeitungen bleiben erhalten. Prüfen Sie beide Änderungen vor dem Speichern.",
    reviewReady: "Beide Änderungen können gemeinsam gespeichert werden. Prüfen Sie das Ergebnis und speichern Sie es.", chooseChanges: "Dieselben Felder wurden geändert. Wählen Sie die Werte aus, die erhalten bleiben sollen, und speichern Sie.",
    saveChanges: "Geprüfte Änderungen speichern", refreshReview: "Neueste Änderungen prüfen", reviewStale: "Sie haben den Workflow während der Prüfung bearbeitet. Aktualisieren Sie den Vergleich, um diese Änderungen einzubeziehen.",
    readOnly: "Nur ansehen", reconnecting: "Warten auf Verbindung…",
  },
  "fr-FR": {
    changedElsewhere: "Modifié ailleurs", reviewHelp: "Le workflow enregistré a changé. Vos modifications sont conservées ici. Examinez les deux avant d’enregistrer.",
    reviewReady: "Les modifications peuvent être conservées ensemble. Vérifiez le résultat, puis enregistrez.", chooseChanges: "Les mêmes champs ont été modifiés. Choisissez les valeurs à conserver ci-dessous, puis enregistrez.",
    saveChanges: "Enregistrer les modifications vérifiées", refreshReview: "Vérifier les dernières modifications", reviewStale: "Vous avez modifié le workflow pendant la vérification. Actualisez la comparaison pour inclure ces modifications.",
    readOnly: "Lecture seule", reconnecting: "En attente de connexion…",
  },
  "es-ES": {
    changedElsewhere: "Modificado en otro lugar", reviewHelp: "El flujo guardado ha cambiado. Tus cambios se conservan aquí. Revisa ambos antes de guardar.",
    reviewReady: "Los cambios se pueden guardar juntos. Revisa el resultado y guarda para continuar.", chooseChanges: "Se han modificado los mismos campos. Elige qué valores conservar y guarda.",
    saveChanges: "Guardar cambios revisados", refreshReview: "Revisar últimos cambios", reviewStale: "Has editado el flujo durante la revisión. Actualiza la comparación para incluir los últimos cambios.",
    readOnly: "Solo lectura", reconnecting: "Esperando conexión…",
  },
  "pt-BR": {
    changedElsewhere: "Alterado em outro lugar", reviewHelp: "O fluxo salvo foi alterado. Suas edições estão preservadas aqui. Revise as duas alterações antes de salvar.",
    reviewReady: "As alterações podem ser salvas juntas. Confira o resultado e salve para continuar.", chooseChanges: "Os mesmos campos foram alterados. Escolha os valores que deseja manter e salve.",
    saveChanges: "Salvar alterações revisadas", refreshReview: "Revisar últimas edições", reviewStale: "Você editou o fluxo durante a revisão. Atualize a comparação para incluir as últimas edições.",
    readOnly: "Somente leitura", reconnecting: "Aguardando conexão…",
  },
  "ru-RU": {
    changedElsewhere: "Изменён в другом месте", reviewHelp: "Сохранённый процесс изменился. Ваши правки сохранены здесь. Проверьте обе версии перед сохранением.",
    reviewReady: "Оба набора изменений можно сохранить вместе. Проверьте результат и сохраните его.", chooseChanges: "В обеих версиях изменены одни и те же поля. Выберите нужные значения и сохраните.",
    saveChanges: "Сохранить проверенные изменения", refreshReview: "Проверить последние правки", reviewStale: "Вы изменили процесс во время проверки. Обновите сравнение, чтобы включить последние правки.",
    readOnly: "Только просмотр", reconnecting: "Ожидание подключения…",
  },
};
