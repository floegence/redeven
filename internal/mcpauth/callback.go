package mcpauth

import (
	"html/template"
	"net/http"

	"golang.org/x/text/language"
)

var callbackLocales = []string{"en-US", "zh-CN", "zh-TW", "ja-JP", "ko-KR", "de-DE", "es-ES", "fr-FR", "pt-BR", "ru-RU"}
var callbackMatcher = language.NewMatcher([]language.Tag{language.AmericanEnglish, language.SimplifiedChinese, language.TraditionalChinese, language.Japanese, language.Korean, language.German, language.EuropeanSpanish, language.French, language.BrazilianPortuguese, language.Russian})
var callbackPage = template.Must(template.New("callback").Parse(`<!doctype html><html lang="{{.Locale}}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{{.Title}} · Redeven</title><style>html{color-scheme:light dark}body{font:16px system-ui;max-width:28rem;margin:16vh auto;padding:24px;background:light-dark(#fafafa,#151515);color:light-dark(#242424,#eee)}h1{font-size:26px;font-weight:600;letter-spacing:-.02em}p{line-height:1.6;color:light-dark(#555,#bbb)}</style><main><h1>{{.Title}}</h1><p>{{.Body}}</p></main></html>`))

func writeCallbackPage(w http.ResponseWriter, r *http.Request) {
	_, index := language.MatchStrings(callbackMatcher, r.Header.Get("Accept-Language"))
	locale := callbackLocales[index]
	text := callbackMessages[locale]
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_ = callbackPage.Execute(w, struct{ Locale, Title, Body string }{locale, text.Title, text.Body})
}
