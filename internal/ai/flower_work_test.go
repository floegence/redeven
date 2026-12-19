package ai

import (
	"slices"
	"strings"
	"testing"

	"github.com/floegence/redeven/internal/flowerwork"
)

func TestProjectRoleOnlyCoordinates(t *testing.T) {
	work := &flowerwork.Resolved{Binding: flowerwork.Binding{Kind: "project.role"}, Profile: flowerWorkProfile("project.role")}
	for _, name := range []string{"terminal_exec", "file_read", "computer_use", "skill_use", "web_fetch", "mcp_fixture", "subagent_manage", "future_tool"} {
		if flowerWorkToolAllowed(work, name) || !flowerWorkToolAllowed(nil, name) {
			t.Errorf("unexpected authority for %s", name)
		}
	}
}

func TestFlowerWorkProfileConformance(t *testing.T) {
	const authoring = "redeven-automation-authoring"
	catalog := []SkillMeta{{Name: "ordinary"}, {Name: pluginAuthoringSkillName}, {Name: tessivenSkillName}, {Name: authoring}}
	profiles := append([]flowerwork.Profile{{ID: "ordinary"}}, flowerWorkProfiles...)
	for _, profile := range profiles {
		t.Run(profile.ID, func(t *testing.T) {
			var work *flowerwork.Resolved
			if profile.ID != "ordinary" {
				work = &flowerwork.Resolved{Profile: profile}
			}
			available := scopedFlowerSkills(catalog, work)
			for _, skill := range catalog {
				want := skill.Name == "ordinary" || slices.Contains(profile.Skills, skill.Name)
				if skill.Name == authoring {
					want = profile.ID == "automation.design"
				}
				got := slices.ContainsFunc(available, func(value SkillMeta) bool { return value.Name == skill.Name })
				if got != want || profile.AllowsSkill(skill.Name, flowerWorkProfiles) != want {
					t.Fatalf("skill %s: catalog=%t activation=%t want=%t", skill.Name, got, profile.AllowsSkill(skill.Name, flowerWorkProfiles), want)
				}
			}
			for _, def := range builtInToolDefinitions() {
				owned := def.Namespace == "builtin.tessiven" || def.Namespace == "builtin.automation" || def.Namespace == "builtin.app_author" || def.Namespace == "builtin.project_worker" || def.Namespace == "builtin.project" && def.Name != "environment_projects"
				want := !owned || work != nil && profile.AllowsTool(def.Name)
				if got := flowerWorkToolAllowed(work, def.Name); got != want {
					t.Fatalf("tool %s=%t want=%t", def.Name, got, want)
				}
			}
			if work == nil {
				return
			}
			contract := profile.ResultContract
			required := profile.ID == "automation.execute" || profile.ID == "app.analyze"
			if contract.Required != required || contract.Kind == "" || contract.Description == "" {
				t.Fatalf("incomplete result contract: %+v", contract)
			}
			if contract.SubmissionTool != "" && !profile.AllowsTool(contract.SubmissionTool) {
				t.Fatal("result submission tool is outside profile")
			}
			guidance := contract.Guidance()
			if !strings.Contains(guidance, contract.Kind) || !strings.Contains(guidance, contract.Description) {
				t.Fatal("result contract absent from guidance")
			}
		})
	}
}

func TestFlowerWorkProfileDeclarationScopesNewCapabilities(t *testing.T) {
	// The shared selectors need no name/prefix branch for another registered mode.
	original := flowerWorkProfiles
	flowerWorkProfiles = append(slices.Clone(original), flowerwork.Profile{ID: "fixture.review", ToolNames: []string{"fixture_inspect"}, Skills: []string{"fixture-review"}})
	defer func() { flowerWorkProfiles = original }()
	profile := flowerWorkProfile("fixture.review")
	for _, work := range []*flowerwork.Resolved{nil, {Profile: flowerWorkProfile("tessiven.design")}, {Profile: profile}} {
		allowed := work != nil && work.Profile.ID == profile.ID
		if flowerWorkToolAllowed(work, "fixture_inspect") != allowed {
			t.Fatal("new profile tool scope")
		}
		if got := scopedFlowerSkills([]SkillMeta{{Name: "fixture-review"}}, work); (len(got) == 1) != allowed {
			t.Fatal("new profile skill scope")
		}
	}
}
