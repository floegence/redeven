// Package marketstats implements Redeven's first-adoption adapter to the public
// market. Statistics are passive evidence, never package or execution authority.
package marketstats

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/floegence/redevplugin/v3/pkg/pluginidentity"
)

const DefaultOrigin = "https://plugins.redeven.com"

var templateID = regexp.MustCompile(`^git_[a-f0-9]{48}$`)

func ValidID(kind, id string) bool {
	if len(id) > 128 {
		return false
	}
	if kind == "template" {
		return templateID.MatchString(id)
	}
	parts := strings.Split(id, ".")
	return kind == "plugin" && len(parts) == 4 && pluginidentity.Validate(pluginidentity.Identity{
		PublisherID: strings.Join(parts[:3], "."), PluginID: id,
	}) == nil
}

type Count struct {
	Total     int64 `json:"total"`
	Recent    int64 `json:"recent"`
	StartedAt int64 `json:"started_at"`
	SampledAt int64 `json:"sampled_at"`
}

func (c Count) Valid() bool {
	return c.Total >= 1 && c.Total <= 9007199254740991 && c.Recent >= 0 && c.Recent <= c.Total && c.StartedAt > 0 && c.SampledAt >= c.StartedAt
}
func endpoint(origin string) (string, error) {
	if origin == "" {
		origin = DefaultOrigin
	}
	u, e := url.Parse(origin)
	if e != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") || (u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1" || u.Hostname() == "::1"))) {
		return "", errors.New("invalid statistics origin")
	}
	u.Path = "/v1/adoptions"
	return u.String(), nil
}
func clientFor(client *http.Client) *http.Client {
	c := http.Client{}
	if client != nil {
		c = *client
	}
	c.Timeout = 10 * time.Second
	c.CheckRedirect = func(*http.Request, []*http.Request) error { return errors.New("statistics redirects are not accepted") }
	return &c
}

// Fetch returns a complete bounded snapshot for requested identities. A missing
// count means no evidence; callers must not replace it with a fabricated zero.
func Fetch(ctx context.Context, client *http.Client, origin, kind string, ids []string) (map[string]*Count, error) {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	base, err := endpoint(origin)
	if err != nil {
		return nil, err
	}
	result := map[string]*Count{}
	if len(ids) > 20000 {
		return nil, errors.New("statistics item limit exceeded")
	}
	for start := 0; start < len(ids); start += 100 {
		end := min(start+100, len(ids))
		q := url.Values{"kind": {kind}}
		wanted := map[string]bool{}
		for _, id := range ids[start:end] {
			if !ValidID(kind, id) {
				return nil, errors.New("invalid statistics identity")
			}
			q.Add("id", id)
			wanted[id] = true
		}
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+"?"+q.Encode(), nil)
		if err != nil {
			return nil, err
		}
		res, err := clientFor(client).Do(req)
		if err != nil {
			return nil, err
		}
		raw, err := io.ReadAll(io.LimitReader(res.Body, 65537))
		res.Body.Close()
		if err != nil || len(raw) > 65536 || res.StatusCode != 200 {
			return nil, errors.New("statistics unavailable")
		}
		var page struct {
			Data []struct {
				ItemID string `json:"item_id"`
				Total  int64  `json:"total"`
				Recent int64  `json:"recent"`
			} `json:"data"`
			Meta struct {
				StartedAt  int64 `json:"started_at"`
				SampledAt  int64 `json:"sampled_at"`
				WindowDays int   `json:"window_days"`
			} `json:"meta"`
		}
		if json.Unmarshal(raw, &page) != nil || page.Data == nil || page.Meta.WindowDays != 30 || page.Meta.StartedAt <= 0 || page.Meta.SampledAt < page.Meta.StartedAt || page.Meta.SampledAt > time.Now().Add(5*time.Minute).UnixMilli() {
			return nil, errors.New("invalid statistics snapshot")
		}
		for _, v := range page.Data {
			c := &Count{v.Total, v.Recent, page.Meta.StartedAt, page.Meta.SampledAt}
			if !wanted[v.ItemID] || result[v.ItemID] != nil || !c.Valid() {
				return nil, fmt.Errorf("invalid statistics item")
			}
			result[v.ItemID] = c
		}
	}
	return result, nil
}
