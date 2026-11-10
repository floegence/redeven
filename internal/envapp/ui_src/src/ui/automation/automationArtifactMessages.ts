import type { RedevenLocale } from "../i18n";

type ArtifactCopy = {
  introduction: string;
  emptyDescription: string;
  pendingDescription: string;
  finishedDescription: string;
  selectRun: string;
  documents: string;
  details: string;
};

export const automationArtifactMessages = {
  "en-US": {
    introduction: "Reports and documents from your workflow",
    emptyDescription: "Tell Flower what you want to deliver. Reports created by your workflow will be collected here.",
    pendingDescription: "Outputs from this run will appear here as they are delivered.",
    finishedDescription: "This run did not deliver a report. You can refine the delivery steps with Flower.",
    selectRun: "Choose a run",
    documents: "Delivered files",
    details: "Document details",
  },
  "zh-CN": {
    introduction: "查看流程生成的报告与文档",
    emptyDescription: "告诉 Flower 你希望交付什么。流程生成的报告会集中保存在这里。",
    pendingDescription: "本次运行生成的制品，会在交付后显示在这里。",
    finishedDescription: "本次运行没有交付报告。你可以让 Flower 完善流程中的交付步骤。",
    selectRun: "选择一次运行",
    documents: "本次交付",
    details: "文档信息",
  },
  "zh-TW": {
    introduction: "查看流程產生的報告與文件",
    emptyDescription: "告訴 Flower 你希望交付什麼。流程產生的報告會集中儲存在這裡。",
    pendingDescription: "本次執行產生的成果，會在交付後顯示在這裡。",
    finishedDescription: "本次執行沒有交付報告。你可以請 Flower 完善流程中的交付步驟。",
    selectRun: "選擇一次執行",
    documents: "本次交付",
    details: "文件資訊",
  },
  "ja-JP": {
    introduction: "ワークフローが作成したレポートと文書",
    emptyDescription: "何を作成したいか Flower に伝えてください。ワークフローで作成したレポートはここに保存されます。",
    pendingDescription: "今回の実行で作成された成果物は、納品後にここに表示されます。",
    finishedDescription: "今回の実行ではレポートが納品されませんでした。Flower と納品手順を見直せます。",
    selectRun: "実行を選択",
    documents: "納品ファイル",
    details: "文書の詳細",
  },
  "ko-KR": {
    introduction: "워크플로가 생성한 보고서와 문서",
    emptyDescription: "어떤 결과물을 원하는지 Flower에 알려 주세요. 워크플로가 생성한 보고서는 여기에 모입니다.",
    pendingDescription: "이번 실행의 결과물은 전달이 완료되면 여기에 표시됩니다.",
    finishedDescription: "이번 실행에서는 보고서가 전달되지 않았습니다. Flower와 함께 결과물 전달 단계를 다듬을 수 있습니다.",
    selectRun: "실행 선택",
    documents: "전달된 파일",
    details: "문서 정보",
  },
  "de-DE": {
    introduction: "Berichte und Dokumente aus Ihrem Workflow",
    emptyDescription: "Beschreiben Sie Flower das gewünschte Ergebnis. Die Berichte Ihres Workflows werden hier gesammelt.",
    pendingDescription: "Die Ergebnisse dieses Laufs erscheinen hier, sobald sie bereitstehen.",
    finishedDescription: "Dieser Lauf hat keinen Bericht bereitgestellt. Sie können die Ausgabeschritte mit Flower verfeinern.",
    selectRun: "Lauf auswählen",
    documents: "Bereitgestellte Dateien",
    details: "Dokumentdetails",
  },
  "fr-FR": {
    introduction: "Les rapports et documents de votre workflow",
    emptyDescription: "Indiquez à Flower le résultat souhaité. Les rapports créés par votre workflow seront réunis ici.",
    pendingDescription: "Les résultats de cette exécution apparaîtront ici dès leur livraison.",
    finishedDescription: "Cette exécution n’a livré aucun rapport. Vous pouvez affiner les étapes de livraison avec Flower.",
    selectRun: "Choisir une exécution",
    documents: "Fichiers livrés",
    details: "Informations du document",
  },
  "es-ES": {
    introduction: "Informes y documentos de tu flujo de trabajo",
    emptyDescription: "Cuéntale a Flower qué quieres obtener. Los informes creados por tu flujo se reunirán aquí.",
    pendingDescription: "Los resultados de esta ejecución aparecerán aquí cuando se entreguen.",
    finishedDescription: "Esta ejecución no entregó ningún informe. Puedes mejorar los pasos de entrega con Flower.",
    selectRun: "Elegir una ejecución",
    documents: "Archivos entregados",
    details: "Información del documento",
  },
  "pt-BR": {
    introduction: "Relatórios e documentos do seu fluxo de trabalho",
    emptyDescription: "Conte ao Flower o que você deseja receber. Os relatórios criados pelo fluxo serão reunidos aqui.",
    pendingDescription: "Os resultados desta execução aparecerão aqui quando forem entregues.",
    finishedDescription: "Esta execução não entregou um relatório. Você pode aprimorar as etapas de entrega com o Flower.",
    selectRun: "Escolher uma execução",
    documents: "Arquivos entregues",
    details: "Informações do documento",
  },
  "ru-RU": {
    introduction: "Отчёты и документы вашего процесса",
    emptyDescription: "Расскажите Flower, какой результат вам нужен. Созданные процессом отчёты будут собраны здесь.",
    pendingDescription: "Результаты этого запуска появятся здесь после передачи.",
    finishedDescription: "В этом запуске отчёт не был передан. Вы можете уточнить шаги передачи вместе с Flower.",
    selectRun: "Выберите запуск",
    documents: "Переданные файлы",
    details: "Сведения о документе",
  },
} satisfies Record<RedevenLocale, ArtifactCopy>;
