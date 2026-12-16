import type { RedevenLocale } from '../../../desktop/src/shared/i18n/localeMeta';

type NavigationCopy = {
  general: string;
  environment: string;
  apps: string;
  access: string;
  diagnostics: string;
  host: string;
  connections: string;
  models: string;
  permissions: string;
  skip: string;
  returnToList: string;
  search: string;
  font: string;
  theme: string;
  model: string;
  provider: string;
  proxy: string;
  history: string;
  password: string;
  skills: string;
  plugins: string;
};

export const settingsNavigationLocale: Record<RedevenLocale, NavigationCopy> = {
  'en-US': {
    general: 'Preferences', environment: 'Environment & tools', apps: 'Apps & services', access: 'Access control', diagnostics: 'Storage & diagnostics',
    host: 'Host apps & desktop', connections: 'App connections', models: 'Models', permissions: 'Permissions',
    skip: 'Skip to settings content', returnToList: 'Return to category', search: 'Search settings',
    font: 'Font', theme: 'Theme', model: 'Model', provider: 'Model provider', proxy: 'Proxy', history: 'History', password: 'Password', skills: 'Skills', plugins: 'Plugins',
  },
  'zh-CN': {
    general: '偏好设置', environment: '环境与工具', apps: '应用与服务', access: '访问控制', diagnostics: '存储与诊断',
    host: '主机共享与远程桌面', connections: '应用连接', models: '模型', permissions: '权限',
    skip: '跳到设置内容', returnToList: '返回分类首页', search: '搜索设置',
    font: '字体', theme: '主题', model: '模型', provider: '模型提供商', proxy: '代理', history: '历史记录', password: '密码', skills: '技能', plugins: '插件',
  },
  'zh-TW': {
    general: '偏好設定', environment: '環境與工具', apps: '應用程式與服務', access: '存取控制', diagnostics: '儲存空間與診斷',
    host: '主機共享與遠端桌面', connections: '應用程式連線', models: '模型', permissions: '權限',
    skip: '跳至設定內容', returnToList: '返回分類首頁', search: '搜尋設定',
    font: '字型', theme: '佈景主題', model: '模型', provider: '模型供應商', proxy: '代理伺服器', history: '歷史記錄', password: '密碼', skills: '技能', plugins: '外掛程式',
  },
  'de-DE': {
    general: 'Einstellungen', environment: 'Umgebung und Tools', apps: 'Apps und Dienste', access: 'Zugriffskontrolle', diagnostics: 'Speicher und Diagnose',
    host: 'Host-Apps und Desktop', connections: 'App-Verbindungen', models: 'Modelle', permissions: 'Berechtigungen',
    skip: 'Zum Einstellungsinhalt', returnToList: 'Zur Kategorie zurück', search: 'Einstellungen suchen',
    font: 'Schriftart', theme: 'Design', model: 'Modell', provider: 'Modellanbieter', proxy: 'Proxy', history: 'Verlauf', password: 'Passwort', skills: 'Fähigkeiten', plugins: 'Plugins',
  },
  'fr-FR': {
    general: 'Préférences', environment: 'Environnement et outils', apps: 'Applis et services', access: 'Contrôle d’accès', diagnostics: 'Stockage et diagnostic',
    host: 'Applis et bureau hôtes', connections: 'Connexions des applis', models: 'Modèles', permissions: 'Autorisations',
    skip: 'Aller aux paramètres', returnToList: 'Revenir à la catégorie', search: 'Chercher un réglage',
    font: 'Police', theme: 'Thème', model: 'Modèle', provider: 'Fournisseur de modèles', proxy: 'Proxy', history: 'Historique', password: 'Mot de passe', skills: 'Compétences', plugins: 'Extensions',
  },
  'es-ES': {
    general: 'Preferencias', environment: 'Entorno y herramientas', apps: 'Apps y servicios', access: 'Control de acceso', diagnostics: 'Almacenamiento y diagnóstico',
    host: 'Apps y escritorio del host', connections: 'Conexiones de apps', models: 'Modelos', permissions: 'Permisos',
    skip: 'Ir al contenido de ajustes', returnToList: 'Volver a la categoría', search: 'Buscar ajustes',
    font: 'Fuente', theme: 'Tema', model: 'Modelo', provider: 'Proveedor de modelos', proxy: 'Proxy', history: 'Historial', password: 'Contraseña', skills: 'Habilidades', plugins: 'Complementos',
  },
  'ja-JP': {
    general: '個人設定', environment: '環境とツール', apps: 'アプリとサービス', access: 'アクセス制御', diagnostics: 'ストレージと診断',
    host: 'ホストアプリとデスクトップ', connections: 'アプリ接続', models: 'モデル', permissions: '権限',
    skip: '設定内容に移動', returnToList: 'カテゴリに戻る', search: '設定を検索',
    font: 'フォント', theme: 'テーマ', model: 'モデル', provider: 'モデルプロバイダー', proxy: 'プロキシ', history: '履歴', password: 'パスワード', skills: 'スキル', plugins: 'プラグイン',
  },
  'ko-KR': {
    general: '환경설정', environment: '환경 및 도구', apps: '앱 및 서비스', access: '접근 제어', diagnostics: '저장 공간 및 진단',
    host: '호스트 앱 및 데스크톱', connections: '앱 연결', models: '모델', permissions: '권한',
    skip: '설정 내용으로 이동', returnToList: '카테고리로 돌아가기', search: '설정 검색',
    font: '글꼴', theme: '테마', model: '모델', provider: '모델 제공업체', proxy: '프록시', history: '기록', password: '비밀번호', skills: '스킬', plugins: '플러그인',
  },
  'pt-BR': {
    general: 'Preferências', environment: 'Ambiente e ferramentas', apps: 'Apps e serviços', access: 'Controle de acesso', diagnostics: 'Armazenamento e diagnóstico',
    host: 'Apps e área de trabalho do host', connections: 'Conexões de apps', models: 'Modelos', permissions: 'Permissões',
    skip: 'Ir para o conteúdo das configurações', returnToList: 'Voltar à categoria', search: 'Buscar configurações',
    font: 'Fonte', theme: 'Tema', model: 'Modelo', provider: 'Provedor de modelos', proxy: 'Proxy', history: 'Histórico', password: 'Senha', skills: 'Habilidades', plugins: 'Plugins',
  },
  'ru-RU': {
    general: 'Предпочтения', environment: 'Среда и инструменты', apps: 'Приложения и службы', access: 'Контроль доступа', diagnostics: 'Хранилище и диагностика',
    host: 'Приложения и рабочий стол хоста', connections: 'Подключения приложений', models: 'Модели', permissions: 'Разрешения',
    skip: 'Перейти к настройкам', returnToList: 'Вернуться к категории', search: 'Поиск настроек',
    font: 'Шрифт', theme: 'Тема', model: 'Модель', provider: 'Поставщик моделей', proxy: 'Прокси', history: 'История', password: 'Пароль', skills: 'Навыки', plugins: 'Плагины',
  },
};
