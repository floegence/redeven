package projectchannels

import (
	"context"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/floegence/redeven/internal/projects"
)

type githubPerson struct {
	Login, Type string
	ID          int64
}
type issueComment struct {
	ID      int64
	Body    string
	User    githubPerson
	Created time.Time `json:"created_at"`
	Updated time.Time `json:"updated_at"`
	Issue   string    `json:"issue_url"`
}

func (gateway *Gateway) ConfirmGitHub(ctx context.Context, link projects.ChannelLink, request, permalink string, authorized func() bool) error {
	if link.Platform != "github" || authorized == nil || !authorized() {
		return projects.ErrInvalid
	}
	state, err := gateway.store.Channel(ctx, link.Owner, link.Project, link.ID)
	if err != nil || state.Revision != link.Revision {
		return projects.ErrConflict
	}
	index := slices.IndexFunc(state.Requests, func(row projects.ChannelRequest) bool {
		return row.ID == request && row.CanVerify && row.Reply == "unknown"
	})
	if index < 0 {
		return projects.ErrConflict
	}
	row := state.Requests[index]
	base, comment, ok := strings.Cut(strings.TrimSpace(permalink), "#issuecomment-")
	id, err := strconv.ParseInt(comment, 10, 64)
	issue := "https://github.com/" + row.Address
	if !ok || err != nil || id <= 0 || strconv.FormatInt(id, 10) != comment || (!strings.EqualFold(base, issue) && !strings.EqualFold(base, strings.Replace(issue, "/issues/", "/pull/", 1))) {
		return projects.ErrInvalid
	}
	token, err := gateway.replyToken(ctx, link)
	if err != nil || token == "" || !authorized() {
		return ErrAccount
	}
	var result issueComment
	if err = gateway.get(ctx, githubAPI+"repos/"+link.Target+"/issues/comments/"+comment, token, &result); err != nil {
		return err
	}
	expectedType := "User"
	if link.Installation != 0 {
		expectedType = "Bot"
	}
	if result.ID != id || result.User.Type != expectedType || !strings.EqualFold(result.User.Login, strings.TrimPrefix(link.Label, "@")) || !strings.EqualFold(result.Issue, githubAPI+"repos/"+row.Address) || result.Created.IsZero() || !result.Updated.Equal(result.Created) || !authorized() {
		return projects.ErrConflict
	}
	return gateway.store.ConfirmGitHubReply(ctx, link, request, comment, result.Body, result.Created.UnixMilli())
}

func (gateway *Gateway) gitHubAccess(ctx context.Context, link *projects.ChannelLink, key *credential, initial bool) (string, error) {
	root := githubAPI + "repos/" + link.Target
	token := key.Secret
	if key.App != "" {
		conn := connection{App: key.App, Installation: link.Installation, key: parsePrivateKey(key.Secret)}
		if conn.key == nil {
			return "", ErrAccount
		}
		var err error
		if initial {
			jwt, err := conn.jwt()
			if err != nil {
				return "", ErrAccount
			}
			var install struct {
				ID   int64
				Slug string `json:"app_slug"`
			}
			if gateway.get(ctx, root+"/installation", jwt, &install) != nil || install.ID <= 0 || !identifier.MatchString(install.Slug) {
				return "", ErrAccount
			}
			link.Installation, conn.Installation, link.Mention, link.Label = install.ID, install.ID, install.Slug, install.Slug+"[bot]"
			_, name, _ := strings.Cut(link.Target, "/")
			token, err = gateway.mintInstallationToken(ctx, conn, "repositories", []string{name})
			if err != nil || token == "" {
				return "", ErrAccount
			}
		} else {
			token, err = gateway.installationToken(ctx, conn, link.Source)
			if err != nil || token == "" {
				return "", ErrAccount
			}
		}
	}
	var repo struct {
		ID   int64
		Name string `json:"full_name"`
	}
	if err := gateway.get(ctx, root, token, &repo); err != nil {
		return "", err
	}
	if repo.ID <= 0 || !strings.EqualFold(repo.Name, link.Target) || !initial && link.Source != strconv.FormatInt(repo.ID, 10) {
		return "", ErrTarget
	}
	link.Source = strconv.FormatInt(repo.ID, 10)
	return token, nil
}

func (gateway *Gateway) verifyGitHub(ctx context.Context, link *projects.ChannelLink, key *credential) error {
	var self githubPerson
	if key.App == "" {
		if gateway.get(ctx, githubAPI+"user", key.Secret, &self) != nil || self.ID <= 0 || self.Type != "User" || !identifier.MatchString(self.Login) {
			return ErrAccount
		}
		link.Label = "@" + self.Login
		if link.Mention == "" {
			link.Mention = "redeven"
		}
		if len(link.Senders) == 0 {
			link.Senders = []string{self.Login}
		}
	}
	if len(link.Senders) == 0 {
		return ErrSender
	}
	token, err := gateway.gitHubAccess(ctx, link, key, true)
	if err != nil {
		return err
	}
	for _, name := range link.Senders {
		person := self
		if !strings.EqualFold(name, self.Login) {
			person = githubPerson{}
			if gateway.get(ctx, githubAPI+"users/"+name, token, &person) != nil {
				return ErrSender
			}
		}
		if !strings.EqualFold(name, person.Login) || person.Type != "User" || person.ID <= 0 {
			return ErrSender
		}
		link.Users = append(link.Users, strconv.FormatInt(person.ID, 10))
	}
	var probe []issueComment
	return gateway.get(ctx, githubAPI+"repos/"+link.Target+"/issues/comments?per_page=1&since="+url.QueryEscape(time.Now().UTC().Format(time.RFC3339)), token, &probe)
}

func (gateway *Gateway) pullGitHub(ctx context.Context, link projects.ChannelLink, key credential) (int64, error) {
	started := time.Now().UnixMilli()
	token, err := gateway.gitHubAccess(ctx, &link, &key, false)
	if err != nil {
		return link.Cursor, err
	}
	since := time.UnixMilli(link.Cursor).Add(-5 * time.Second).UTC().Format(time.RFC3339)
	root := githubAPI + "repos/" + link.Target + "/issues/"
	for page := 1; page <= 10; page++ {
		var comments []issueComment
		endpoint := root + "comments?sort=updated&direction=asc&per_page=100&page=" + strconv.Itoa(page) + "&since=" + url.QueryEscape(since)
		if err := gateway.get(ctx, endpoint, token, &comments); err != nil {
			return link.Cursor, err
		}
		for _, comment := range comments {
			sender := strconv.FormatInt(comment.User.ID, 10)
			if comment.User.Type != "User" || !slices.Contains(link.Users, sender) || comment.ID <= 0 || !comment.Created.Equal(comment.Updated) || comment.Created.IsZero() {
				continue
			}
			words := strings.Fields(comment.Body)
			prefix := "@" + link.Mention
			if len(words) < 2 || !strings.EqualFold(words[0], prefix) && !strings.EqualFold(words[0], prefix+"[bot]") && !strings.EqualFold(words[0], "`"+prefix+"`") {
				continue
			}
			if len(comment.Issue) <= len(root) || !strings.EqualFold(comment.Issue[:len(root)], root) {
				continue
			}
			address := link.Target + "/issues/" + comment.Issue[len(root):]
			body := strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(comment.Body), words[0]))
			if !issueAddress.MatchString(address) || len(body) > 2048 {
				continue
			}
			input := projects.ChannelRequest{Body: body, Address: address, Message: strconv.FormatInt(comment.ID, 10), Sender: sender, Created: comment.Created.UnixMilli()}
			if err := gateway.store.ReceiveManagedChannel(ctx, link, input); err != nil {
				return link.Cursor, err
			}
		}
		if len(comments) < 100 {
			return started, nil
		}
		if page == 10 && comments[99].Updated.UnixMilli() > link.Cursor+5000 {
			return min(started, comments[99].Updated.UnixMilli()), nil
		}
	}
	return link.Cursor, ErrTarget
}
