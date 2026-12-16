package projectchannels

import (
	"context"
	"encoding/json"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/projects"
	"github.com/larksuite/oapi-sdk-go/v3/event/dispatcher"
	larkim "github.com/larksuite/oapi-sdk-go/v3/service/im/v1"
	larkws "github.com/larksuite/oapi-sdk-go/v3/ws"
)

type quietLog struct{}

func (quietLog) Debug(context.Context, ...any) {}
func (quietLog) Info(context.Context, ...any)  {}
func (quietLog) Warn(context.Context, ...any)  {}
func (quietLog) Error(context.Context, ...any) {}

func (gateway *Gateway) feishuNames(ctx context.Context, token, path string, names []string) ([]string, error) {
	ids := make([]string, len(names))
	pageToken := ""
	for page := 0; page < 20; page++ {
		var result struct {
			Code int
			Data struct {
				More  bool   `json:"has_more"`
				Next  string `json:"page_token"`
				Items []struct {
					Name   string
					Chat   string `json:"chat_id"`
					Member string `json:"member_id"`
				}
			}
		}
		params := url.Values{"page_size": {"100"}}
		if pageToken != "" {
			params.Set("page_token", pageToken)
		}
		if path != "chats" {
			params.Set("member_id_type", "open_id")
		}
		if gateway.get(ctx, feishuAPI+"im/v1/"+path+"?"+params.Encode(), token, &result) != nil || result.Code != 0 {
			return nil, ErrTarget
		}
		for _, item := range result.Data.Items {
			id := item.Chat
			if path != "chats" {
				id = item.Member
			}
			for index, name := range names {
				if name != item.Name && name != id {
					continue
				}
				if !identifier.MatchString(id) || ids[index] != "" && ids[index] != id {
					return nil, ErrTarget
				}
				ids[index] = id
			}
		}
		if !result.Data.More {
			if slices.Contains(ids, "") {
				return nil, ErrTarget
			}
			return ids, nil
		}
		if result.Data.Next == "" {
			return nil, ErrTarget
		}
		pageToken = result.Data.Next
	}
	return nil, ErrTarget
}

func (gateway *Gateway) verifyFeishu(ctx context.Context, link *projects.ChannelLink, key *credential) error {
	if !identifier.MatchString(key.App) {
		return ErrAccount
	}
	token, err := gateway.tenantToken(ctx, connection{App: key.App, Secret: key.Secret})
	if err != nil || token == "" {
		return ErrAccount
	}
	var info struct {
		Code int
		Bot  struct {
			Open string `json:"open_id"`
		}
	}
	if gateway.get(ctx, feishuAPI+"bot/v3/info", token, &info) != nil || info.Code != 0 || !identifier.MatchString(info.Bot.Open) {
		return ErrAccount
	}
	key.Bot = info.Bot.Open
	link.Label = key.App
	link.Mention = key.Bot
	groups, err := gateway.feishuNames(ctx, token, "chats", []string{link.Target})
	if err != nil {
		return ErrTarget
	}
	link.Source = groups[0]
	link.Users, err = gateway.feishuNames(ctx, token, "chats/"+link.Source+"/members", link.Senders)
	if err != nil {
		return ErrSender
	}
	return nil
}

func (gateway *Gateway) receiveFeishu(ctx context.Context, link projects.ChannelLink, key credential, event *larkim.P2MessageReceiveV1) error {
	if event == nil || event.EventV2Base == nil || event.EventV2Base.Header == nil || event.Schema != "2.0" || event.EventV2Base.Header.EventType != "im.message.receive_v1" || event.EventV2Base.Header.AppID != key.App || event.EventV2Base.Header.TenantKey == "" || event.Event == nil {
		return nil
	}
	sender, message := event.Event.Sender, event.Event.Message
	if sender == nil || sender.SenderId == nil || sender.SenderId.OpenId == nil || sender.SenderType == nil || *sender.SenderType != "user" || sender.TenantKey == nil || *sender.TenantKey != event.EventV2Base.Header.TenantKey {
		return nil
	}
	if message == nil || message.ChatType == nil || *message.ChatType != "group" || message.MessageType == nil || *message.MessageType != "text" || message.MessageId == nil || !identifier.MatchString(*message.MessageId) || message.Content == nil || message.ChatId == nil || message.CreateTime == nil || len(message.Mentions) != 1 {
		return nil
	}
	mention := message.Mentions[0]
	if mention == nil || mention.Id == nil || mention.Id.OpenId == nil || *mention.Id.OpenId != key.Bot || mention.Key == nil || !strings.HasPrefix(*mention.Key, "@_user_") {
		return nil
	}
	var content struct{ Text string }
	created, err := strconv.ParseInt(*message.CreateTime, 10, 64)
	if err != nil || json.Unmarshal([]byte(*message.Content), &content) != nil {
		return nil
	}
	words := strings.Fields(content.Text)
	if len(words) < 2 || words[0] != *mention.Key {
		return nil
	}
	body := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(content.Text), words[0]))
	if len(body) > 2048 {
		return nil
	}
	links, err := gateway.store.ActiveChannelLinks(ctx)
	if err != nil {
		return err
	}
	for _, target := range links {
		if target.Account == link.Account && target.Source == *message.ChatId && slices.Contains(target.Users, *sender.SenderId.OpenId) {
			err := gateway.store.ReceiveManagedChannel(ctx, target, projects.ChannelRequest{Sender: *sender.SenderId.OpenId, Address: target.Source, Message: *message.MessageId, Body: body, Created: created})
			if err == nil {
				gateway.Notify()
			}
			return err
		}
	}
	return nil
}

func (gateway *Gateway) listenFeishu(ctx context.Context, link projects.ChannelLink) {
	status := func(fault string) {
		links, _ := gateway.store.ActiveChannelLinks(ctx)
		for _, target := range links {
			if target.Account == link.Account {
				_ = gateway.store.ChannelProgress(ctx, target, 0, fault)
			}
		}
	}
	for ctx.Err() == nil {
		key, err := gateway.credential(ctx, link)
		if err == nil {
			handler := dispatcher.NewEventDispatcher("", "").OnP2MessageReceiveV1(func(_ context.Context, event *larkim.P2MessageReceiveV1) error {
				return gateway.receiveFeishu(ctx, link, key, event)
			})
			handler.Config.Logger = quietLog{}
			client := larkws.NewClient(key.App, key.Secret, larkws.WithEventHandler(handler), larkws.WithLogger(quietLog{}), larkws.WithHttpClient(gateway.client), larkws.WithAutoReconnect(false), larkws.WithOnReady(func() { status("") }))
			_ = client.Start(ctx)
			status("sync")
		} else {
			status("account")
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(30 * time.Second):
		}
	}
}
