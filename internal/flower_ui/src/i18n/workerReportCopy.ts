const catalog = {
  'en-US': ['Result saved · Summary pending', 'Summarize with current model', 'Redi could not finish the summary. Check the model selected below. Recovery uses saved results and does not rerun the Worker.'],
  'zh-CN': ['结果已保留，Redi 未能汇总', '用当前模型汇总', '请确认输入框中选择的模型。恢复时只读取并签收已有结果，不会重新派单。'],
  'zh-TW': ['已保留結果，Redi 未能彙整', '使用目前模型彙整', '請確認輸入框中選取的模型。復原時只會讀取並簽收現有結果，不會重新指派工作。'],
  'de-DE': ['Ergebnis gespeichert · Zusammenfassung ausstehend', 'Mit aktuellem Modell zusammenfassen', 'Redi konnte die Zusammenfassung nicht abschließen. Prüfe das unten ausgewählte Modell. Es werden nur gespeicherte Ergebnisse verwendet, ohne den Worker erneut zu starten.'],
  'es-ES': ['Resultado guardado · Resumen pendiente', 'Resumir con el modelo actual', 'Redi no pudo terminar el resumen. Comprueba el modelo seleccionado abajo. Se usarán los resultados guardados sin volver a ejecutar el Worker.'],
  'fr-FR': ['Résultat enregistré · Synthèse en attente', 'Résumer avec le modèle actuel', 'Redi n’a pas pu terminer la synthèse. Vérifiez le modèle sélectionné en bas. Les résultats enregistrés seront utilisés sans relancer le Worker.'],
  'ja-JP': ['結果は保存済みです。要約は未完了です', '現在のモデルで要約', 'Redi は要約を完了できませんでした。入力欄のモデルを確認してください。保存済みの結果を使うため、Worker は再実行されません。'],
  'ko-KR': ['결과 저장됨 · 요약 대기 중', '현재 모델로 요약', 'Redi가 요약을 완료하지 못했습니다. 아래에서 선택한 모델을 확인하세요. 저장된 결과만 사용하며 Worker를 다시 실행하지 않습니다.'],
  'pt-BR': ['Resultado salvo · Resumo pendente', 'Resumir com o modelo atual', 'O Redi não conseguiu concluir o resumo. Confira o modelo selecionado abaixo. Os resultados salvos serão usados sem executar o Worker novamente.'],
  'ru-RU': ['Результат сохранён · Сводка не готова', 'Составить сводку текущей моделью', 'Redi не удалось завершить сводку. Проверьте выбранную ниже модель. Будут использованы сохранённые результаты без повторного запуска Worker.'],
} as const satisfies Record<string, readonly [string, string, string]>;

export function workerReportCopy(locale: string) {
  const [pending, summarize, detail] = catalog[locale as keyof typeof catalog] ?? catalog['en-US'];
  return { pending, summarize, detail };
}
