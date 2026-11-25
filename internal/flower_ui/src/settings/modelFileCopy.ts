const labels = {
  'en-US': ['Model profiles', 'Import JSON', 'Export JSON', 'Add to this configuration', 'Use only this profile', 'Restore previous configuration', 'Apply changes', 'Models removed', 'Invalid model file (maximum 1 MiB).', 'Configuration applied.'],
  'zh-CN': ['模型方案', '导入 JSON', '导出 JSON', '添加到当前配置', '仅使用此方案', '恢复原配置', '应用更改', '移出列表的模型', '模型文件无效（最大 1 MiB）。', '配置已应用。'],
  'zh-TW': ['模型設定檔', '匯入 JSON', '匯出 JSON', '加入目前設定', '只使用此設定檔', '還原先前設定', '套用變更', '移出清單的模型', '模型檔案無效（上限 1 MiB）。', '已套用設定。'],
  'de-DE': ['Modellprofile', 'JSON importieren', 'JSON exportieren', 'Zur Konfiguration hinzufügen', 'Nur dieses Profil verwenden', 'Vorherige Konfiguration wiederherstellen', 'Änderungen anwenden', 'Entfernte Modelle', 'Ungültige Modelldatei (maximal 1 MiB).', 'Konfiguration angewendet.'],
  'es-ES': ['Perfiles de modelos', 'Importar JSON', 'Exportar JSON', 'Añadir a la configuración', 'Usar solo este perfil', 'Restaurar la configuración anterior', 'Aplicar cambios', 'Modelos retirados', 'Archivo de modelos no válido (máximo 1 MiB).', 'Configuración aplicada.'],
  'fr-FR': ['Profils de modèles', 'Importer un JSON', 'Exporter en JSON', 'Ajouter à la configuration', 'Utiliser uniquement ce profil', 'Rétablir la configuration précédente', 'Appliquer les modifications', 'Modèles retirés', 'Fichier de modèles non valide (1 Mio maximum).', 'Configuration appliquée.'],
  'ja-JP': ['モデルプロファイル', 'JSON を読み込む', 'JSON を書き出す', '現在の設定に追加', 'このプロファイルのみ使用', '以前の設定に戻す', '変更を適用', '一覧から外れるモデル', 'モデルファイルが無効です（上限 1 MiB）。', '設定を適用しました。'],
  'ko-KR': ['모델 프로필', 'JSON 가져오기', 'JSON 내보내기', '현재 설정에 추가', '이 프로필만 사용', '이전 설정 복원', '변경 사항 적용', '목록에서 제외할 모델', '잘못된 모델 파일입니다(최대 1 MiB).', '설정을 적용했습니다.'],
  'pt-BR': ['Perfis de modelos', 'Importar JSON', 'Exportar JSON', 'Adicionar à configuração atual', 'Usar apenas este perfil', 'Restaurar configuração anterior', 'Aplicar alterações', 'Modelos removidos', 'Arquivo de modelos inválido (máximo de 1 MiB).', 'Configuração aplicada.'],
  'ru-RU': ['Профили моделей', 'Импорт JSON', 'Экспорт JSON', 'Добавить к текущим настройкам', 'Использовать только этот профиль', 'Восстановить предыдущие настройки', 'Применить изменения', 'Исключаемые модели', 'Недопустимый файл моделей (не более 1 МиБ).', 'Настройки применены.'],
} as const;

export function modelFileCopy(locale: string) {
  const all = { 'en-US': 'All providers', 'zh-CN': '全部模型提供商', 'zh-TW': '所有模型供應商', 'de-DE': 'Alle Anbieter', 'es-ES': 'Todos los proveedores', 'fr-FR': 'Tous les fournisseurs', 'ja-JP': 'すべてのプロバイダー', 'ko-KR': '모든 제공업체', 'pt-BR': 'Todos os provedores', 'ru-RU': 'Все поставщики' } as const;
  const cancelLabels = { 'en-US': 'Cancel', 'zh-CN': '取消', 'zh-TW': '取消', 'de-DE': 'Abbrechen', 'es-ES': 'Cancelar', 'fr-FR': 'Annuler', 'ja-JP': 'キャンセル', 'ko-KR': '취소', 'pt-BR': 'Cancelar', 'ru-RU': 'Отмена' } as const;
  const [title, load, download, add, replace, restore, apply, removed, invalid, applied] = labels[locale as keyof typeof labels] ?? labels['en-US'];
  return { title, load, download, add, replace, restore, apply, removed, invalid, applied, all: all[locale as keyof typeof labels] ?? all['en-US'], cancel: cancelLabels[locale as keyof typeof labels] ?? cancelLabels['en-US'] };
}
