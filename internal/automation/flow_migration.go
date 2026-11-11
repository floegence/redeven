package automation

import (
	"database/sql"
	"fmt"
)

// Only editable definitions change. Published facts and active canonical
// attempts remain pinned to the original definition; revoked grants fence new
// effects while cancellation is reconciled by the existing engine.
func migrateGenericFlows(tx *sql.Tx) error {
	rows, err := tx.Query("SELECT body FROM workflows WHERE json_extract(body,'$.plugin') IS NULL")
	if err != nil {
		return err
	}
	var all []Workflow
	for rows.Next() {
		w, e := decodeRow[Workflow](rows)
		if e != nil {
			rows.Close()
			return e
		}
		all = append(all, w)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return err
	}
	for _, w := range all {
		if w.Definition.Format != 0 {
			return fmt.Errorf("unsupported workflow format: %w", ErrInvalid)
		}
		d := w.Definition
		d.Format = FlowFormat
		removed := map[string][]string{}
		for _, n := range d.Nodes {
			if n.Kind == "join" {
				removed[n.ID] = n.DependsOn
			}
		}
		var expand func([]string, map[string]bool) []string
		expand = func(deps []string, seen map[string]bool) []string {
			var out []string
			for _, dep := range deps {
				if seen[dep] {
					continue
				}
				seen[dep] = true
				if nested, ok := removed[dep]; ok {
					out = append(out, expand(nested, seen)...)
				} else {
					out = append(out, dep)
				}
			}
			return out
		}
		var nodes []Node
		for _, n := range d.Nodes {
			if n.Kind == "join" {
				continue
			}
			n.DependsOn = expand(n.DependsOn, map[string]bool{})
			switch n.Kind {
			case "agent":
				n.Kind = "task"
			case "tool":
				n.Kind = "task"
				n.Instruction = "Use the authorized Flower tool to perform this exact read, preserving the configured target and parameters. Original tool: " + n.Tool + ". Parameters: " + string(n.Parameters)
				n.Tool = ""
			case "render":
				n.Kind = "task"
				n.Instruction = "Create the requested document in the run outputs directory using the supplied template as reference. Read predecessor results from shared workflow context. Submit a completion receipt with the file path."
				n.References = append(n.References, Reference{ID: "template", Kind: "text", Label: "Document template", Value: n.Template, Mode: "fixed"})
				n.Template = ""
			case "deliver":
				n.Kind = "task"
				n.Instruction = "Verify the predecessor output files and return their paths and a concise completion summary. Do not send them to any external destination."
				n.Tool = ""
				if n.RequireReview {
					n.Kind = "wait"
					n.Wait = &Wait{Mode: "approval"}
					n.Instruction = ""
				}
				n.RequireReview = false
			case "parallel":
				child := Node{ID: "work", Title: n.Title, Kind: "task", Instruction: n.Instruction, Parameters: n.Parameters, OutputSchema: n.OutputSchema}
				n.Steps = []Node{child}
				n.Instruction = ""
				n.OutputSchema = nil
				n.Parameters = nil
			case "condition":
			default:
				return fmt.Errorf("unsupported legacy node kind %s: %w", n.Kind, ErrInvalid)
			}
			nodes = append(nodes, n)
		}
		for i := range nodes {
			for _, dep := range nodes[i].DependsOn {
				for _, parent := range nodes {
					if parent.ID == dep && parent.Kind == "condition" {
						if nodes[i].Branches == nil {
							nodes[i].Branches = map[string]string{}
						}
						nodes[i].Branches[dep] = "true"
					}
				}
			}
		}
		d.Nodes = nodes
		w.Definition = d
		w.Revision++
		w.PublishedRevision = 0
		if _, err = tx.Exec("UPDATE workflows SET body=? WHERE id=?", encodeWorkflow(w), w.ID); err != nil {
			return err
		}
		if _, err = tx.Exec("UPDATE grants SET body=json_set(body,'$.enabled',json('false')) WHERE workflow_id=?", w.ID); err != nil {
			return err
		}
		if _, err = tx.Exec("UPDATE runs SET body=json_set(body,'$.cancel_requested',json('true'),'$.status','canceling') WHERE workflow_id=? AND json_extract(body,'$.status') NOT IN ('completed','partial','failed','canceled')", w.ID); err != nil {
			return err
		}
	}
	return nil
}
