package projectchannels

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/projects"
)

const feishuAPI = "https://open.feishu.cn/open-apis/"

func (conn connection) feishu(header http.Header, body []byte) (event, string, error) {
	var envelope struct{ Encrypt string }
	if json.Unmarshal(body, &envelope) != nil {
		return event{}, "", invalid
	}
	stamp, nonce := header.Get("X-Lark-Request-Timestamp"), header.Get("X-Lark-Request-Nonce")
	seconds, err := strconv.ParseInt(stamp, 10, 64)
	signature, decodeErr := hex.DecodeString(header.Get("X-Lark-Signature"))
	want := sha256.Sum256(append([]byte(stamp+nonce+conn.EncryptKey), body...))
	signed := err == nil && decodeErr == nil && nonce != "" && seconds >= time.Now().Unix()-300 && seconds <= time.Now().Unix()+300 && hmac.Equal(signature, want[:])
	if !signed && header.Get("X-Lark-Signature") != "" {
		return event{}, "", invalid
	}
	raw, err := base64.StdEncoding.DecodeString(envelope.Encrypt)
	if err != nil || len(raw) < 2*aes.BlockSize || len(raw)%aes.BlockSize != 0 {
		return event{}, "", invalid
	}
	key := sha256.Sum256([]byte(conn.EncryptKey))
	block, err := aes.NewCipher(key[:])
	if err != nil {
		return event{}, "", invalid
	}
	plain := raw[aes.BlockSize:]
	cipher.NewCBCDecrypter(block, raw[:aes.BlockSize]).CryptBlocks(plain, plain)
	padding := int(plain[len(plain)-1])
	if padding == 0 || padding > aes.BlockSize || !bytes.Equal(plain[len(plain)-padding:], bytes.Repeat([]byte{byte(padding)}, padding)) {
		return event{}, "", invalid
	}
	var payload struct {
		Type, Token, Challenge, Schema string
		Header                         struct {
			Token  string
			App    string `json:"app_id"`
			Type   string `json:"event_type"`
			ID     string `json:"event_id"`
			Tenant string `json:"tenant_key"`
		}
		Event struct {
			Sender struct {
				Type string `json:"sender_type"`
				ID   struct {
					OpenID string `json:"open_id"`
				} `json:"sender_id"`
				Tenant string `json:"tenant_key"`
			}
			Message struct {
				ID       string `json:"message_id"`
				Chat     string `json:"chat_id"`
				Type     string `json:"message_type"`
				ChatType string `json:"chat_type"`
				Created  string `json:"create_time"`
				Content  string
				Mentions []struct {
					Key string
					ID  struct {
						OpenID string `json:"open_id"`
					}
				}
			}
		}
	}
	if json.Unmarshal(plain[:len(plain)-padding], &payload) != nil {
		return event{}, "", invalid
	}
	if payload.Type == "url_verification" && hmac.Equal([]byte(payload.Token), []byte(conn.Verification)) && payload.Challenge != "" {
		return event{}, payload.Challenge, nil
	}
	if !signed || payload.Schema != "2.0" || !hmac.Equal([]byte(payload.Header.Token), []byte(conn.Verification)) || payload.Header.Tenant != conn.Tenant || payload.Header.App != conn.App || payload.Header.ID == "" {
		return event{}, "", invalid
	}
	message, sender := payload.Event.Message, payload.Event.Sender
	if payload.Header.Type != "im.message.receive_v1" || sender.Type != "user" || sender.Tenant != conn.Tenant || message.Type != "text" || message.ChatType != "group" || !identifier.MatchString(message.ID) || len(message.Mentions) != 1 || message.Mentions[0].ID.OpenID != conn.Bot {
		return event{}, "", nil
	}
	var content struct{ Text string }
	created, err := strconv.ParseInt(message.Created, 10, 64)
	if err != nil || json.Unmarshal([]byte(message.Content), &content) != nil {
		return event{}, "", invalid
	}
	keyText := message.Mentions[0].Key
	parts := strings.Fields(content.Text)
	if !strings.HasPrefix(keyText, "@_user_") || len(parts) < 2 || parts[0] != keyText {
		return event{}, "", nil
	}
	return event{message.Chat, projects.ChannelRequest{Sender: sender.ID.OpenID, Address: message.Chat, Message: message.ID, Body: strings.TrimPrefix(strings.TrimSpace(content.Text), keyText), Created: created}}, "", nil
}

func (gateway *Gateway) tenantToken(ctx context.Context, conn connection) (string, error) {
	var result struct {
		Code  int
		Token string `json:"tenant_access_token"`
	}
	if err := gateway.post(ctx, feishuAPI+"auth/v3/tenant_access_token/internal", "", map[string]string{"app_id": conn.App, "app_secret": conn.Secret}, &result); err != nil || result.Code != 0 {
		return "", invalid
	}
	return result.Token, nil
}

func (gateway *Gateway) replyFeishu(ctx context.Context, token string, input projects.ChannelRequest) (string, error) {
	var result struct {
		Code int
		Data struct {
			ID string `json:"message_id"`
		}
	}
	if !identifier.MatchString(input.Message) {
		return "", invalid
	}
	text := "Redeven: the project role verified this work. Receipt: " + input.ID
	if input.Body != "" {
		text = input.Body
	}
	content, _ := json.Marshal(map[string]string{"text": text})
	err := gateway.post(ctx, feishuAPI+"im/v1/messages/"+input.Message+"/reply", token, map[string]any{"msg_type": "text", "content": string(content), "reply_in_thread": true, "uuid": input.ID}, &result)
	if err != nil || result.Code != 0 || !identifier.MatchString(result.Data.ID) {
		return "", invalid
	}
	return result.Data.ID, nil
}
