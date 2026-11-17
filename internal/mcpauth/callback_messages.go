package mcpauth

// Scoped translations for the host-owned browser callback. Completion is shown
// only in Redeven after token exchange and the connection commit have finished.
var callbackMessages = map[string]struct{ Title, Body string }{
	"en-US": {"Continue in Redeven", "Return to Redeven to view the sign-in result. You can close this tab."},
	"zh-CN": {"返回 Redeven", "请返回 Redeven 查看登录结果。你可以关闭此标签页。"},
	"zh-TW": {"返回 Redeven", "請返回 Redeven 查看登入結果。你可以關閉此分頁。"},
	"ja-JP": {"Redeven に戻る", "Redeven に戻ってログイン結果を確認してください。このタブは閉じてもかまいません。"},
	"ko-KR": {"Redeven으로 돌아가기", "Redeven으로 돌아가 로그인 결과를 확인하세요. 이 탭은 닫아도 됩니다."},
	"de-DE": {"Zurück zu Redeven", "Kehren Sie zu Redeven zurück, um das Ergebnis der Anmeldung zu sehen. Sie können diesen Tab schließen."},
	"es-ES": {"Volver a Redeven", "Vuelve a Redeven para ver el resultado del inicio de sesión. Puedes cerrar esta pestaña."},
	"fr-FR": {"Revenir à Redeven", "Revenez à Redeven pour consulter le résultat de la connexion. Vous pouvez fermer cet onglet."},
	"pt-BR": {"Voltar ao Redeven", "Volte ao Redeven para ver o resultado do login. Você pode fechar esta aba."},
	"ru-RU": {"Вернуться в Redeven", "Вернитесь в Redeven, чтобы увидеть результат входа. Эту вкладку можно закрыть."},
}
