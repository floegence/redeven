package ai

import "github.com/floegence/redeven/internal/projects"

// Released execution receipts can carry the former operation names. Expand
// only the functions those operations previously authorized, before filtering.
func normalizeHistoricalRoleAllowlist(allowed map[string]struct{}) {
	_, delegate := allowed["worker_agent_delegate"]
	_, manage := allowed["worker_agent_manage"]
	if delegate && manage {
		allowed["worker_start"] = struct{}{}
	}
	if manage {
		allowed["work_lookup"] = struct{}{}
	}
	for old, current := range map[string]string{
		"worker_agent_delegate": "worker_continue",
		"worker_agent_manage":   "worker_control",
		"worker_agent_report":   "worker_result",
		"project_resources":     "capability_lookup",
		"project_assign":        "role_delegate",
	} {
		if _, ok := allowed[old]; ok {
			delete(allowed, old)
			allowed[current] = struct{}{}
		}
	}
}

type workerDispatchInput struct {
	nativeWorkerScope
	WorkerID     string `json:"worker_agent_id"`
	Task         string `json:"task"`
	RepositoryID string `json:"repository_id"`
}

type workerStartInput struct {
	workerDispatchInput
	Goal     string `json:"goal"`
	Criteria string `json:"acceptance_criteria"`
}

type workerContinueInput struct {
	workerDispatchInput
	WorkItemID          string `json:"work_item_id"`
	PreviousRunID       string `json:"previous_run_id"`
	ReturnedDigest      string `json:"returned_sha256"`
	VerificationCommand string `json:"verification_command"`
}

func decodeWorkerDispatch(name string, args map[string]any) (workerContinueInput, string, string, error) {
	var input workerContinueInput
	var start workerStartInput
	switch name {
	case "worker_start":
		if decodeAutomationArgs(args, &start) != nil {
			return input, "", "", projects.ErrInvalid
		}
		input.workerDispatchInput = start.workerDispatchInput
	case "worker_continue":
		if decodeAutomationArgs(args, &input) != nil {
			return input, "", "", projects.ErrInvalid
		}
	default:
		return input, "", "", ErrProjectThreadScope
	}
	return input, start.Goal, start.Criteria, input.nativeWorkerScope.validate()
}
