package projects

import (
	"path/filepath"
	"testing"

	"github.com/floegence/redeven/internal/session"
	"github.com/google/uuid"
)

func TestProjectQuestions(t *testing.T) {
	ctx := t.Context()
	path := filepath.Join(t.TempDir(), "projects.sqlite")
	s, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { s.Close() }()
	o := session.PersonalDataOwner{User: "owner", Environment: "local", Namespace: "test"}
	p, err := s.Apply(ctx, o, "", "create", "", Change{Name: "Studio", RequestID: uuid.NewString()})
	if err != nil {
		t.Fatal(err)
	}
	workspace, _ := s.Workspace(ctx, o, p)
	r := workspace.Roles[0].ID
	bindTestThread(t, ctx, s, o, p, r, 1, "origin")
	b, _, _ := s.Thread(ctx, o, "origin")
	item, err := s.OpenConversationWork(ctx, o, p, r, "origin", "", "calculator", "criteria", "calc")
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec("DROP TABLE project_questions; PRAGMA user_version=29"); err != nil {
		t.Fatal(err)
	}
	s.Close()
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	a := Ask{Request: "where", Title: "Destination", Fields: []QuestionField{{ID: "location", Label: "Path", Kind: "select_or_write", Options: []QuestionOption{{"here", "Local"}}}, {ID: "name", Label: "Name", Kind: "write"}}, Item: item}
	publish := func() (Question, error) { return s.PublishQuestion(ctx, o, b, "turn", "run", "tool", "effect", a) }
	q, err := publish()
	if err != nil || q.State != "pending" {
		t.Fatal(q, err)
	}
	again, err := publish()
	if err != nil || again.ID != q.ID {
		t.Fatal(again, err)
	}
	a.Title = "altered"
	if _, err = publish(); err != ErrConflict {
		t.Fatal(err)
	}
	other := o
	other.User = "another"
	if qs, err := s.Questions(ctx, other, p); err != nil || len(qs) != 0 {
		t.Fatal(qs, err)
	}
	if _, err = s.OpenConversationWork(ctx, o, p, r, "origin", "", "weather", "criteria", "weather"); err != nil {
		t.Fatal(err)
	}
	answer := func(reply Reply) (Question, error) { return s.AnswerQuestion(ctx, o, p, q.ID, "generation", reply) }
	reply := Reply{Answers: []Answer{{ID: "location", Option: "here", Text: "both"}, {ID: "name", Text: "calc"}}}
	if _, err = answer(reply); err != ErrInvalid {
		t.Fatal(err)
	}
	reply.Answers[0].Text = ""
	race := Reply{Answers: []Answer{{ID: "location", Text: "another path"}, {ID: "name", Text: "calc"}}}
	result := make(chan error, 2)
	for _, v := range []Reply{reply, race} {
		go func() { _, err := answer(v); result <- err }()
	}
	if e, f := <-result, <-result; !(e == nil && f == ErrConflict || f == nil && e == ErrConflict) {
		t.Fatal(e, f)
	}
	s.Close()
	s, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	list, err := s.Questions(ctx, o, p)
	if err != nil || len(list) != 1 || list[0].State != "saved" || list[0].Key != q.Key {
		t.Fatal(list, err)
	}
	if err = s.ConfirmQuestion(ctx, list[0], list[0].Key); err != nil {
		t.Fatal(err)
	}
	got, err := answer(*list[0].Reply)
	if err != nil || got.State != "delivered" || got.Key != q.Key {
		t.Fatal(got, err)
	}
	if _, err = answer(Reply{Dismiss: true}); err != ErrConflict {
		t.Fatal(err)
	}
	a.Item = ""
	a.Request = "new"
	q, err = s.PublishQuestion(ctx, o, b, "next", "newrun", "tool2", "effect2", a)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = s.db.Exec("UPDATE projects SET archived=1 WHERE id=?", p); err != nil {
		t.Fatal(err)
	}
	if _, err = answer(reply); err != ErrConflict {
		t.Fatal(err)
	}
}
