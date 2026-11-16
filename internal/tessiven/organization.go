package tessiven

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"reflect"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Organization belongs to the library, independently of immutable documents.
type Organization struct {
	Revision int64    `json:"revision"`
	Pinned   bool     `json:"pinned"`
	Tags     []string `json:"tags"`
}
type OrganizationRequest struct {
	ExpectedRevision int64     `json:"expected_revision"`
	Pinned           *bool     `json:"pinned,omitempty"`
	Tags             *[]string `json:"tags,omitempty"`
}

var ErrOrganizationConflict = errors.New("tessiven library organization has changed; refresh before updating")

const canvasSelect = `SELECT c.id,c.title,c.description,c.latest_version,c.archived,c.created_at,c.updated_at,c.flower_thread_id,EXISTS(SELECT 1 FROM canvas_deletions d WHERE d.canvas_id=c.id AND d.state='deleting'),COALESCE(o.revision,0),COALESCE(o.pinned,0),COALESCE(o.tags,'[]') FROM canvases c LEFT JOIN canvas_organization o ON o.canvas_id=c.id`

func normalizeTags(tags []string) ([]string, error) {
	if len(tags) > 12 {
		return nil, ErrInvalidRequest
	}
	result := []string{}
	for _, tag := range tags {
		tag = strings.TrimSpace(tag)
		if tag == "" || !utf8.ValidString(tag) || utf8.RuneCountInString(tag) > 48 || strings.ContainsFunc(tag, unicode.IsControl) {
			return nil, ErrInvalidRequest
		}
		if !slices.Contains(result, tag) {
			result = append(result, tag)
		}
	}
	slices.Sort(result)
	return result, nil
}
func verifyOrganizationTags(raw string) error {
	var tags []string
	if err := json.Unmarshal([]byte(raw), &tags); err != nil {
		return err
	}
	normalized, err := normalizeTags(tags)
	if err != nil || !reflect.DeepEqual(tags, normalized) {
		return ErrInvalidRequest
	}
	return nil
}
func (s *Service) Organize(ctx context.Context, id string, req OrganizationRequest) (Canvas, error) {
	if req.ExpectedRevision < 0 || req.Pinned == nil && req.Tags == nil {
		return Canvas{}, ErrInvalidRequest
	}
	var tags []string
	var err error
	if req.Tags != nil {
		tags, err = normalizeTags(*req.Tags)
		if err != nil {
			return Canvas{}, err
		}
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return Canvas{}, err
	}
	defer tx.Rollback()
	var c Canvas
	if err := scanCanvas(tx.QueryRowContext(ctx, canvasSelect+` WHERE c.id=?`, id), &c); err != nil {
		return Canvas{}, notFound(err)
	}
	if c.Deleting {
		return Canvas{}, ErrDeleting
	}
	next := Organization{Tags: []string{}}
	if c.Organization != nil {
		next = *c.Organization
	}
	if next.Revision != req.ExpectedRevision {
		return Canvas{}, ErrOrganizationConflict
	}
	if req.Pinned != nil {
		next.Pinned = *req.Pinned
	}
	if req.Tags != nil {
		next.Tags = tags
	}
	next.Revision++
	raw, err := json.Marshal(next.Tags)
	if err != nil {
		return Canvas{}, err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO canvas_organization(canvas_id,revision,pinned,tags) VALUES(?,?,?,?) ON CONFLICT(canvas_id) DO UPDATE SET revision=excluded.revision,pinned=excluded.pinned,tags=excluded.tags`, id, next.Revision, next.Pinned, string(raw))
	if err != nil {
		return Canvas{}, err
	}
	if err := tx.Commit(); err != nil {
		return Canvas{}, err
	}
	c.Organization = &next
	s.publish()
	return c, nil
}

type libraryCursor struct {
	Pinned  bool   `json:"p"`
	Updated int64  `json:"u"`
	ID      string `json:"i"`
}

func (s *Service) List(ctx context.Context, query, cursor string, archived bool, tagFilter ...string) (Library, error) {
	result := Library{Canvases: []Canvas{}, Tags: []string{}}
	if len(query) > 512 || len(cursor) > 512 || len(tagFilter) > 1 {
		return result, ErrInvalidRequest
	}
	tag := ""
	if len(tagFilter) == 1 {
		tag = tagFilter[0]
	}
	if tag != "" {
		if _, err := normalizeTags([]string{tag}); err != nil {
			return result, err
		}
	}
	var after libraryCursor
	if cursor != "" {
		raw, err := base64.RawURLEncoding.DecodeString(cursor)
		if err != nil || json.Unmarshal(raw, &after) != nil || after.ID == "" || after.Updated < 0 {
			return result, ErrInvalidRequest
		}
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return result, err
	}
	defer tx.Rollback()
	const matching = `c.archived=? AND (instr(lower(c.title),lower(?))>0 OR instr(lower(c.description),lower(?))>0)`
	rows, err := tx.QueryContext(ctx, canvasSelect+` WHERE `+matching+` AND (?='' OR EXISTS(SELECT 1 FROM json_each(o.tags) WHERE value=?)) AND (?='' OR COALESCE(o.pinned,0)<? OR (COALESCE(o.pinned,0)=? AND (c.updated_at<? OR (c.updated_at=? AND c.id>?)))) ORDER BY COALESCE(o.pinned,0) DESC,c.updated_at DESC,c.id LIMIT 101`, archived, query, query, tag, tag, cursor, after.Pinned, after.Pinned, after.Updated, after.Updated, after.ID)
	if err != nil {
		return result, err
	}
	for rows.Next() {
		var c Canvas
		if err := scanCanvas(rows, &c); err != nil {
			rows.Close()
			return result, err
		}
		result.Canvases = append(result.Canvases, c)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return result, err
	}
	if len(result.Canvases) > 100 {
		result.Canvases = result.Canvases[:100]
		last := result.Canvases[99]
		raw, err := json.Marshal(libraryCursor{Pinned: last.Organization != nil && last.Organization.Pinned, Updated: last.UpdatedAt, ID: last.ID})
		if err != nil {
			return result, err
		}
		result.NextCursor = base64.RawURLEncoding.EncodeToString(raw)
	}
	// Facets span the matching library, not just the current page or selected tag.
	rows, err = tx.QueryContext(ctx, `SELECT DISTINCT j.value FROM canvases c JOIN canvas_organization o ON o.canvas_id=c.id,json_each(o.tags) j WHERE `+matching+` ORDER BY j.value`, archived, query, query)
	if err != nil {
		return result, err
	}
	for rows.Next() {
		var tag string
		if err := rows.Scan(&tag); err != nil {
			rows.Close()
			return result, err
		}
		result.Tags = append(result.Tags, tag)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return result, err
	}
	return result, tx.Commit()
}
