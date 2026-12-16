package automation

import (
	"encoding/json"
	"strconv"
)

// A nil set means the manual graph has no explicit entry. Nested graphs start
// at their own roots, only after the parent has selected and expanded them.
func reachable(nodes []Node, entry string) map[string]bool {
	children := map[string][]string{}
	queue := []string{}
	hasTrigger := false
	for _, n := range nodes {
		if n.Kind == "trigger" {
			hasTrigger = true
			if entry == "" || entry == n.ID {
				queue = append(queue, n.ID)
			}
		}
		for _, d := range n.DependsOn {
			children[d] = append(children[d], n.ID)
		}
	}
	if !hasTrigger {
		return nil
	}
	seen := map[string]bool{}
	for len(queue) > 0 {
		id := queue[0]
		queue = queue[1:]
		if seen[id] {
			continue
		}
		seen[id] = true
		queue = append(queue, children[id]...)
	}
	return seen
}

func remoteNode(n Node) bool {
	return n.Kind == "task" || n.Kind == "agent" || n.Kind == "parallel" && len(n.Steps) == 0
}

// The same decision applies at expansion and at admission (including retry).
func prerequisites(r Run, n Node) (ready bool, skip string) {
	flow := r.Definition.Format == FlowFormat
	if flow && len(n.Groups) == 0 {
		if set := reachable(r.Definition.Nodes, r.Entry); set != nil && !set[n.ID] {
			return true, "condition_branch"
		}
	}
	selected := len(n.DependsOn) == 0
	failed, excluded := false, false
	for _, d := range n.DependsOn {
		done, ok := nodeStatus(r, d)
		if !done {
			return false, ""
		}
		if !ok {
			failed = true
			continue
		}
		for _, a := range latestAttempts(r, d) {
			if a.State == "skipped" {
				if n.Branches[d] != "" || !flow && n.Kind != "join" {
					excluded = true
				}
				continue
			}
			if exit := n.Branches[d]; exit != "" {
				var v struct {
					Matched *bool `json:"matched"`
				}
				if json.Unmarshal(a.Result, &v) != nil || v.Matched == nil {
					failed = true
					continue
				}
				if strconv.FormatBool(*v.Matched) != exit {
					excluded = true
					continue
				}
			}
			selected = true
		}
	}
	if failed && acceptsPartial(r, n) {
		selected = true
		failed = false
	}
	if failed {
		return true, "dependency_incomplete"
	}
	if excluded || !selected {
		return true, "condition_branch"
	}
	return true, ""
}

// Targets are instance IDs. Changes flow to consumers and enclosing summaries,
// never sideways from a summary back into an unaffected sibling.
func (r Run) Impact(target string) map[string]bool {
	return r.impact(target, 0)
}

// A scoped requirement follows actual reads made before it arrived even if
// a later recovery has retired the consumer. New previews use current reads.
func (r Run) impact(target string, revision int64) map[string]bool {
	affected := map[string]bool{}
	edges := map[string][]string{}
	queue := []string{}
	for _, n := range r.Nodes() {
		if target == "" || target == n.ID || contains(n.Groups, target) {
			queue = append(queue, n.ID)
		}
		for _, d := range n.DependsOn {
			edges[d] = append(edges[d], n.ID)
		}
		edges[n.ID] = append(edges[n.ID], n.Groups...)
	}
	// Only bodies delivered across branches create additional dependencies.
	if target != "" {
		producers := map[int64]string{}
		for _, c := range r.Contributions {
			if c.NodeID != "" {
				producers[c.Revision] = c.NodeID
			}
		}
		for _, a := range r.Attempts {
			if !a.Invalidated || revision > 0 && a.Stale {
				for _, rev := range a.EvidenceRevisions {
					if revision > 0 && rev >= revision {
						continue
					}
					if id := producers[rev]; id != "" {
						edges[id] = append(edges[id], a.NodeID)
					}
				}
			}
		}
	}
	for len(queue) > 0 {
		id := queue[0]
		queue = queue[1:]
		if affected[id] {
			continue
		}
		affected[id] = true
		queue = append(queue, edges[id]...)
	}
	return affected
}

func (r *Run) invalidateResults(c Contribution) {
	affected := r.Impact(c.Target)
	stale := map[string]bool{}
	for i := range r.Attempts {
		a := &r.Attempts[i]
		if a.Invalidated || !affected[a.NodeID] || a.State == "pending" || a.State == "skipped" {
			continue
		}
		n, _ := r.Node(a.NodeID)
		if n.Kind == "trigger" || n.Kind == "wait" && n.Wait != nil && n.Wait.Mode != "approval" {
			continue
		}
		a.Stale = true
		stale[a.ID] = true
	}
	for i := range r.Contributions {
		v := &r.Contributions[i]
		if !v.Invalidated && v.Kind == "result" && stale[v.AttemptID] {
			v.Invalidated = true
			v.WithdrawnAt = c.Revision
		}
	}
	for i := range r.Artifacts {
		v := &r.Artifacts[i]
		if affected[v.NodeID] {
			v.Invalidated = true
		}
	}
}
