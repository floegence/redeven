package projectchannels

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/floegence/redeven/internal/projects"
)

var ErrAnswerModel = errors.New("answer model unavailable")

type AnswerPreview struct {
	Scope    projects.AnswerScope `json:"scope"`
	Excerpts []string             `json:"excerpts"`
}

func (gateway *Gateway) PreviewAnswers(ctx context.Context, link projects.ChannelLink, scope projects.AnswerScope, authorized func() bool) (AnswerPreview, error) {
	var preview AnswerPreview
	if authorized == nil || !authorized() {
		return preview, projects.ErrConflict
	}
	role, err := gateway.store.AnswerRole(ctx, link)
	if err != nil {
		return preview, projects.ErrConflict
	}
	parts, err := gateway.store.AnswerDocument(ctx, link, scope.Document, scope.Digest)
	if err != nil {
		return preview, err
	}
	if gateway.AnswerModel == nil {
		return preview, ErrAnswerModel
	}
	model, err := gateway.AnswerModel(ctx, projects.AnswerPrompt{}, authorized)
	if err != nil || model.Model == "" || model.Profile == "" {
		return preview, ErrAnswerModel
	}
	scope.Version, scope.Model, scope.Profile = role.Version, model.Model, model.Profile
	return AnswerPreview{Scope: scope, Excerpts: parts}, nil
}

func (gateway *Gateway) chooseAnswer(ctx context.Context, link projects.ChannelLink, scope projects.AnswerScope, question string, previous int, current func() bool) (int, []string, error) {
	if gateway.AnswerModel == nil || !current() {
		return 0, nil, projects.ErrConflict
	}
	role, err := gateway.store.AnswerRole(ctx, link)
	if err != nil || scope.Version != role.Version || scope.Profile == "" || scope.Model == "" {
		return 0, nil, projects.ErrConflict
	}
	parts, err := gateway.store.AnswerDocument(ctx, link, scope.Document, scope.Digest)
	if err != nil {
		return 0, nil, err
	}
	prompt := projects.AnswerPrompt{Profile: scope.Profile, Role: role.Name, Question: question, Excerpts: parts, Previous: previous}
	result, err := gateway.AnswerModel(ctx, prompt, current)
	if err != nil || result.Profile != scope.Profile || result.Model != scope.Model || result.Choice < 0 || result.Choice > len(parts) {
		return 0, nil, ErrAnswerModel
	}
	if !current() {
		return 0, nil, projects.ErrConflict
	}
	return result.Choice, parts, nil
}

func (gateway *Gateway) DraftAnswer(ctx context.Context, link projects.ChannelLink, scope projects.AnswerScope, request string, authorized func() bool) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()
	var question string
	current := func() bool {
		if authorized == nil || !authorized() {
			return false
		}
		state, err := gateway.store.Channel(ctx, link.Owner, link.Project, link.ID)
		if err != nil || state.Revision != link.Revision || state.Role != link.Role {
			return false
		}
		for _, row := range state.Requests {
			if row.ID == request && row.Item == "" && row.Reply == "" && slices.Contains(link.Users, row.Sender) {
				question = row.Body
				role, err := gateway.store.AnswerRole(ctx, link)
				if err != nil || role.Version != scope.Version {
					return false
				}
				_, err = gateway.store.AnswerDocument(ctx, link, scope.Document, scope.Digest)
				return err == nil
			}
		}
		return false
	}
	if !current() {
		return "", projects.ErrConflict
	}
	choice, parts, err := gateway.chooseAnswer(ctx, link, scope, question, 0, current)
	if err != nil || choice == 0 {
		return "", err
	}
	return parts[choice-1], nil
}

func (gateway *Gateway) processAnswer(parent context.Context, link projects.ChannelLink, job projects.AnswerJob) {
	ctx, cancel := context.WithTimeout(parent, 50*time.Second)
	defer cancel()
	choice := 0
	claimed := false
	defer func() {
		if !claimed {
			_ = gateway.store.FinishAnswer(parent, job, choice)
		}
	}()
	current := func() bool { return gateway.store.AnswerCurrent(ctx, link, job) }
	stopWatch := make(chan struct{})
	defer close(stopWatch)
	go func() {
		ticker := time.NewTicker(time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-stopWatch:
				return
			case <-ticker.C:
				if !current() {
					cancel()
					return
				}
			}
		}
	}()
	selected, _, err := gateway.chooseAnswer(ctx, link, job.Grant.AnswerScope, job.Request.Body, job.Previous, current)
	if err != nil || selected == 0 {
		return
	}
	choice = selected
	if !job.Grant.Automatic {
		return
	}
	token, err := gateway.replyToken(ctx, link)
	if err != nil || token == "" {
		return
	}
	model, err := gateway.AnswerModel(ctx, projects.AnswerPrompt{}, current)
	if err != nil || model.Profile != job.Grant.Profile || model.Model != job.Grant.Model {
		return
	}
	row, err := gateway.store.ClaimAnswer(ctx, link, job, choice)
	if err != nil {
		return
	}
	claimed = true
	_ = gateway.sendClaimed(parent, link, token, row)
}
