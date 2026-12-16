import type { RedevenLocale } from '../localeMeta';

export const channelChecks = {
  'en-US':['Account verified','Target verified','Message received','Reply confirmed'],
  'zh-CN':['身份验证','目标可访问','收到消息','原处回传'],
  'zh-TW':['身分驗證','可存取目標','收到訊息','原處回覆'],
  'de-DE':['Konto geprüft','Ziel erreichbar','Nachricht empfangen','Antwort bestätigt'],
  'es-ES':['Cuenta verificada','Destino accesible','Mensaje recibido','Respuesta confirmada'],
  'fr-FR':['Compte vérifié','Cible accessible','Message reçu','Réponse confirmée'],
  'ja-JP':['アカウント認証','宛先の確認','メッセージ受信','返信の確認'],
  'ko-KR':['계정 인증','대상 접근','메시지 수신','답장 확인'],
  'pt-BR':['Conta verificada','Destino acessível','Mensagem recebida','Resposta confirmada'],
  'ru-RU':['Аккаунт проверен','Цель доступна','Сообщение получено','Ответ подтверждён'],
} satisfies Record<RedevenLocale,[string,string,string,string]>;

type Guide = Record<'token' | 'app' | 'feishu' | 'member' | 'login' | 'self' | 'assist' | 'prompt',string>;

export const channelGuides = {
  'en-US': {
    assist:'Set up with Flower',prompt:'Help me connect a message channel to this project. Check existing connections and ask for any missing source, sender or role. Prepare the settings for my review. I will authorize in Message channels.',
    token:'Select only this repository with Issues read and write. Comments are checked about every 30 seconds. Replies use your account.',
    app:'Install the app on this repository with Issues read and write. Choose its PEM key. No webhook is needed.',
    feishu:'Add the bot to the group. Allow group and member lookup, mentions and replies. Subscribe to im.message.receive_v1 over a persistent connection in Feishu.',
    member:'Exact group member names separated by commas. Use open IDs for duplicates.',login:'GitHub usernames separated by commas.',self:'GitHub usernames, separated by commas. Leave blank for the token owner only.',
  },
  'zh-CN': {
    assist:'让 Flower 帮我配置',prompt:'帮我为这个项目接入消息渠道。先检查已有连接，缺少来源、发送者或接收角色时请问我。请准备好配置，我会在消息渠道里确认授权。',
    token:'只选择这个仓库，授予 Issues 读写权限。约每 30 秒检查一次评论，回复会使用你的账号。',
    app:'将应用安装到这个仓库并授予 Issues 读写权限，选择应用的 PEM 私钥。无需配置 Webhook。',
    feishu:'将机器人加入群聊，授权查看群和成员、接收 @ 消息和回复。在飞书通过长连接订阅 im.message.receive_v1。',
    member:'填写群成员全名，多人用逗号分隔。重名时请使用 Open ID。',login:'填写 GitHub 用户名，多人用逗号分隔。',self:'填写 GitHub 用户名，多人用逗号分隔。留空只接收令牌所有者的消息。',
  },
  'zh-TW': {
    assist:'請 Flower 協助設定',prompt:'請為此專案設定訊息管道。先檢查現有連線，若缺少來源、傳送者或接收角色請問我。請準備好設定，我會到訊息管道確認授權。',
    token:'僅選取這個儲存庫並授予 Issues 讀寫權限。約每 30 秒檢查一次留言，將以你的帳號回覆。',
    app:'將應用程式安裝到此儲存庫並授予 Issues 讀寫權限，選取應用程式的 PEM 私密金鑰。無須設定 Webhook。',
    feishu:'將機器人加入群組，允許查看群組與成員、接收 @ 訊息及回覆。在飛書透過長連線訂閱 im.message.receive_v1。',
    member:'輸入群組成員全名，以逗號分隔。若有同名成員，請使用 Open ID。',login:'輸入 GitHub 使用者名稱，以逗號分隔。',self:'輸入 GitHub 使用者名稱，以逗號分隔。留空時只接收權杖擁有者的訊息。',
  },
  'de-DE': {
    assist:'Mit Flower einrichten',prompt:'Hilf mir beim Einrichten eines Nachrichtenkanals. Prüfe bestehende Verbindungen und frage nach fehlenden Quellen, Absendern oder Rollen. Bereite die Einstellungen zur Freigabe im Kanal vor.',
    token:'Nur dieses Repository auswählen und Issues mit Lese- und Schreibzugriff erlauben. Kommentare werden etwa alle 30 Sekunden abgerufen. Antworten erfolgen über dein Konto.',
    app:'App mit Lese- und Schreibzugriff auf Issues im Repository installieren und den PEM-Schlüssel auswählen. Kein Webhook erforderlich.',
    feishu:'Bot zur Gruppe hinzufügen. Gruppen- und Mitgliederabfragen, Erwähnungen und Antworten erlauben. In Feishu im.message.receive_v1 über eine dauerhafte Verbindung abonnieren.',
    member:'Vollständige Mitgliedsnamen mit Kommas trennen. Bei gleichen Namen Open IDs verwenden.',login:'GitHub-Benutzernamen mit Kommas trennen.',self:'GitHub-Benutzernamen mit Kommas trennen. Leer lassen, um nur den Token-Inhaber zuzulassen.',
  },
  'es-ES': {
    assist:'Configurar con Flower',prompt:'Ayúdame a conectar un canal. Revisa las conexiones y pregúntame por el origen, los remitentes o el rol si faltan. Prepara la configuración para que la autorice en los canales de mensajes.',
    token:'Selecciona solo este repositorio y concede lectura y escritura en Issues. Los comentarios se consultan cada 30 segundos aproximadamente. Las respuestas se envían desde tu cuenta.',
    app:'Instala la aplicación en este repositorio con lectura y escritura en Issues y elige la clave PEM. No hace falta un webhook.',
    feishu:'Añade el bot al grupo. Permite consultar grupos y miembros, recibir menciones y responder. Suscríbete a im.message.receive_v1 mediante conexión persistente en Feishu.',
    member:'Nombres completos separados por comas. Usa Open ID si coinciden.',login:'Usuarios de GitHub separados por comas.',self:'Usuarios de GitHub separados por comas. En blanco, solo se admite al titular del token.',
  },
  'fr-FR': {
    assist:'Configurer avec Flower',prompt:'Aide-moi à connecter un canal. Vérifie les connexions et demande-moi la source, les expéditeurs et le rôle si nécessaire. Prépare les paramètres pour que je les autorise dans les canaux de messagerie.',
    token:'Sélectionnez uniquement ce dépôt et accordez la lecture et l’écriture sur Issues. Vérification toutes les 30 secondes environ. Les réponses seront publiées avec votre compte.',
    app:'Installez l’application sur ce dépôt avec lecture et écriture sur Issues. Choisissez la clé PEM. Aucun webhook requis.',
    feishu:'Ajoutez le bot au groupe. Autorisez la consultation des groupes et des membres, les mentions et les réponses. Abonnez-vous à im.message.receive_v1 via une connexion persistante dans Feishu.',
    member:'Noms complets séparés par des virgules. En cas d’homonymie, utilisez les Open ID.',login:'Identifiants GitHub séparés par des virgules.',self:'Identifiants GitHub séparés par des virgules. Laissez vide pour limiter au propriétaire du jeton.',
  },
  'ja-JP': {
    assist:'Flower と設定する',prompt:'プロジェクトのメッセージチャネルを設定してください。既存の接続を確認し、不明な送信元、送信者、担当ロールを質問してください。設定の準備ができたら、チャネル画面で私が承認します。',
    token:'このリポジトリのみを選び、Issues の読み書きを許可してください。約 30 秒ごとにコメントを確認し、あなたのアカウントで返信します。',
    app:'Issues の読み書きを許可してこのリポジトリにアプリをインストールし、PEM 秘密鍵を選んでください。Webhook は不要です。',
    feishu:'ボットをグループに追加し、グループとメンバーの参照、メンション受信と返信を許可します。飛書の常時接続で im.message.receive_v1 を購読してください。',
    member:'メンバーのフルネームをカンマで区切って入力します。同名の場合は Open ID を使ってください。',login:'GitHub ユーザー名をカンマで区切って入力します。',self:'GitHub ユーザー名をカンマで区切ります。空欄の場合はトークン所有者のみ許可します。',
  },
  'ko-KR': {
    assist:'Flower와 설정하기',prompt:'프로젝트 메시지 채널 설정을 도와주세요. 기존 연결을 확인하고 출처, 발신자 또는 담당 역할이 불명확하면 질문하세요. 설정을 준비해 주시면 메시지 채널에서 승인하겠습니다.',
    token:'이 저장소만 선택하고 Issues 읽기 및 쓰기를 허용하세요. 약 30초마다 댓글을 확인하고 내 계정으로 답글을 보냅니다.',
    app:'Issues 읽기 및 쓰기를 허용해 이 저장소에 앱을 설치하고 PEM 개인 키를 선택하세요. 웹훅은 필요 없습니다.',
    feishu:'그룹에 봇을 추가하고 그룹 및 멤버 조회, 멘션 수신과 답글 권한을 허용하세요. Feishu에서 지속 연결로 im.message.receive_v1을 구독하세요.',
    member:'멤버 이름을 쉼표로 구분하세요. 동명이인은 Open ID를 사용하세요.',login:'GitHub 사용자 이름을 쉼표로 구분하세요.',self:'GitHub 사용자 이름을 쉼표로 구분하세요. 비워 두면 토큰 소유자만 허용합니다.',
  },
  'pt-BR': {
    assist:'Configurar com Flower',prompt:'Ajude a conectar um canal ao projeto. Confira as conexões e pergunte sobre a origem, os remetentes ou a função se necessário. Prepare a configuração para eu autorizar nos canais de mensagens.',
    token:'Selecione apenas este repositório e permita leitura e escrita em Issues. Os comentários são consultados a cada 30 segundos, aproximadamente. As respostas usam sua conta.',
    app:'Instale o aplicativo neste repositório com leitura e escrita em Issues e escolha a chave PEM. Não é preciso configurar um webhook.',
    feishu:'Adicione o bot ao grupo. Permita consultar grupos e membros, receber menções e responder. Assine im.message.receive_v1 por conexão persistente no Feishu.',
    member:'Nomes completos separados por vírgulas. Para nomes iguais, use Open IDs.',login:'Nomes de usuário do GitHub separados por vírgulas.',self:'Nomes de usuário do GitHub separados por vírgulas. Em branco, só o titular do token é aceito.',
  },
  'ru-RU': {
    assist:'Настроить с Flower',prompt:'Помоги подключить канал сообщений. Проверь подключения. Если неизвестны источник, отправители или роль, спроси меня. Подготовь настройки, а я подтвержу доступ в каналах сообщений.',
    token:'Выберите только этот репозиторий и разрешите чтение и запись Issues. Комментарии проверяются примерно каждые 30 секунд. Ответы отправляются от вашего имени.',
    app:'Установите приложение в этот репозиторий с правами чтения и записи Issues и выберите ключ PEM. Вебхук не нужен.',
    feishu:'Добавьте бота в группу. Разрешите просмотр групп и участников, получение упоминаний и ответы. Подпишитесь на im.message.receive_v1 через постоянное соединение Feishu.',
    member:'Введите полные имена через запятую. Для совпадающих имён используйте Open ID.',login:'Имена пользователей GitHub через запятую.',self:'Имена пользователей GitHub через запятую. Пустое поле разрешает только владельца токена.',
  },
} satisfies Record<RedevenLocale,Guide>;
