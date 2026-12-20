package documents

import (
	"maps"
	"math"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

const (
	maxSheetMerges = 128
	maxSheetRules  = 64
)

// Rule keys are canonical inclusive A1 ranges. A single cell uses A1:A1.
// Conditions only affect rendering. Validation governs every persisted input.
type GridRule struct {
	Kind  string   `json:"kind"`
	Args  []string `json:"args,omitempty"`
	Color int      `json:"color,omitempty"`
}

func (s Worksheet) frozenRows() int {
	if s.Frozen {
		return 1
	}
	return s.FreezeRows
}
func sameLayout(a, b Worksheet) bool {
	equal := func(x, y GridRule) bool {
		return x.Kind == y.Kind && x.Color == y.Color && slices.Equal(x.Args, y.Args)
	}
	return a.frozenRows() == b.frozenRows() && a.FreezeCols == b.FreezeCols && maps.Equal(a.Merges, b.Merges) && maps.EqualFunc(a.Conditions, b.Conditions, equal) && maps.EqualFunc(a.Validation, b.Validation, equal)
}

var decimalInput = regexp.MustCompile(`^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)([eE][+-]?[0-9]+)?$`)

func ruleNumber(v string) (float64, bool) {
	if len(v) > 64 || !decimalInput.MatchString(v) {
		return 0, false
	}
	n, e := strconv.ParseFloat(v, 64)
	return n, e == nil && !math.IsInf(n, 0)
}
func (r GridRule) valid(condition bool) bool {
	if condition {
		if r.Color < 1 || r.Color > 7 {
			return false
		}
	} else if r.Color != 0 {
		return false
	}
	a := r.Args
	switch r.Kind {
	case "check":
		return !condition && len(a) == 0
	case "list":
		if condition || len(a) < 1 || len(a) > 50 {
			return false
		}
		seen := map[string]bool{}
		for _, v := range a {
			if !validName(v, 80) || strings.TrimSpace(v) != v || seen[v] || strings.HasPrefix(v, "=") || strings.HasPrefix(v, "'") {
				return false
			}
			seen[v] = true
		}
		return true
	case "contains":
		return condition && len(a) == 1 && validName(a[0], 80) && strings.TrimSpace(a[0]) != ""
	case "above", "below":
		if !condition || len(a) != 1 {
			return false
		}
		_, ok := ruleNumber(a[0])
		return ok
	case "between":
		if len(a) != 2 {
			return false
		}
		min, ok := ruleNumber(a[0])
		max, ok2 := ruleNumber(a[1])
		return ok && ok2 && min <= max
	}
	return false
}
func (r GridRule) accepts(v string) bool {
	if v == "" {
		return true
	}
	switch r.Kind {
	case "list":
		return slices.Contains(r.Args, v)
	case "check":
		return v == "TRUE" || v == "FALSE"
	case "between":
		n, ok := ruleNumber(v)
		lo, _ := ruleNumber(r.Args[0])
		hi, _ := ruleNumber(r.Args[1])
		return ok && n >= lo && n <= hi
	}
	return false
}
func (r rectangle) overlaps(o rectangle) bool {
	return r.left <= o.right && o.left <= r.right && r.top <= o.bottom && o.top <= r.bottom
}
func (s Worksheet) validLayout() bool {
	if s.Frozen && s.FreezeRows != 0 || s.FreezeRows < 0 || s.FreezeRows > 20 || s.FreezeCols < 0 || s.FreezeCols > 12 || len(s.Merges) > maxSheetMerges || len(s.Validation) > maxSheetRules || len(s.Conditions) > maxSheetRules {
		return false
	}
	var merges []rectangle
	var covered int
	for area, enabled := range s.Merges {
		r, ok := sheetRect(s.ID + "!" + area)
		if !enabled || !ok || r.left == r.right && r.top == r.bottom || r.left <= s.FreezeCols && s.FreezeCols < r.right || r.top <= s.frozenRows() && s.frozenRows() < r.bottom {
			return false
		}
		for _, m := range merges {
			if m.overlaps(r) {
				return false
			}
		}
		merges = append(merges, r)
		covered += (r.bottom - r.top + 1) * (r.right - r.left + 1)
		if covered > MaxWorkbookCells {
			return false
		}
		for y := r.top; y <= r.bottom; y++ {
			for x := r.left; x <= r.right; x++ {
				if (y != r.top || x != r.left) && s.Cells[CellAddress(y, x)] != "" {
					return false
				}
			}
		}
	}
	type validation struct {
		rectangle
		rule GridRule
	}
	var checks []validation
	for _, condition := range []bool{false, true} {
		rules := s.Validation
		if condition {
			rules = s.Conditions
		}
		var prior []rectangle
		for area, rule := range rules {
			r, ok := sheetRect(s.ID + "!" + area)
			if !ok || !rule.valid(condition) {
				return false
			}
			for _, o := range prior {
				if o.overlaps(r) {
					return false
				}
			}
			prior = append(prior, r)
			if condition {
				continue
			}
			checks = append(checks, validation{r, rule})
			for _, m := range merges {
				if m.overlaps(r) {
					return false
				}
			}
		}
	}
	if len(checks) > 0 {
		for a, v := range s.Cells {
			x, y := coordinate(a)
			for _, c := range checks {
				if x >= c.left && x <= c.right && y >= c.top && y <= c.bottom && !c.rule.accepts(v) {
					return false
				}
			}
		}
	}
	return true
}
func (s Worksheet) accepts(a, v string) bool {
	for area := range s.Merges {
		r, _ := sheetRect(s.ID + "!" + area)
		if r.contains(a) && a != CellAddress(r.top, r.left) {
			return false
		}
	}
	for area, rule := range s.Validation {
		r, _ := sheetRect(s.ID + "!" + area)
		if r.contains(a) {
			return rule.accepts(v)
		}
	}
	return true
}
