import type { RedevenLocale } from "../i18n";

export const automationSurfaceMessages: Record<RedevenLocale, { manage: string; noHistory: string; publishFirst: string }> = {
  "en-US": { manage: "Manage workflow", noHistory: "No scheduled runs yet", publishFirst: "Publish this version to enable its schedule." },
  "zh-CN": { manage: "管理流程", noHistory: "暂无计划运行记录", publishFirst: "发布当前版本后即可启用运行计划。" },
  "zh-TW": { manage: "管理流程", noHistory: "尚無排程執行紀錄", publishFirst: "發布目前版本後即可啟用排程。" },
  "ja-JP": { manage: "ワークフローの管理", noHistory: "スケジュール実行履歴はまだありません", publishFirst: "このバージョンを公開するとスケジュールを有効にできます。" },
  "ko-KR": { manage: "워크플로 관리", noHistory: "예약 실행 기록이 없습니다", publishFirst: "현재 버전을 게시하면 일정을 활성화할 수 있습니다." },
  "de-DE": { manage: "Workflow verwalten", noHistory: "Noch keine geplanten Ausführungen", publishFirst: "Veröffentliche diese Version, um den Zeitplan zu aktivieren." },
  "fr-FR": { manage: "Gérer le workflow", noHistory: "Aucune exécution planifiée pour le moment", publishFirst: "Publiez cette version pour activer la planification." },
  "es-ES": { manage: "Gestionar flujo", noHistory: "Aún no hay ejecuciones programadas", publishFirst: "Publica esta versión para activar la programación." },
  "pt-BR": { manage: "Gerenciar fluxo", noHistory: "Nenhuma execução agendada ainda", publishFirst: "Publique esta versão para ativar o agendamento." },
  "ru-RU": { manage: "Управление процессом", noHistory: "Запусков по расписанию пока нет", publishFirst: "Опубликуйте эту версию, чтобы включить расписание." },
};
