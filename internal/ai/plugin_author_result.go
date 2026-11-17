package ai

import "encoding/json"

// Bound only the model preview; Floret retains the complete output for reading.
// Keep exact identity and complete blockers for every visible method. Counts
// distinguish a partial inventory from an observed absence of blockers.
func boundAuthorCapabilityPreview(record map[string]any) (bool, error) {
	inspection, ok := record["preview_inspection"].(map[string]any)
	if !ok {
		return false, nil
	}
	preview, _ := inspection["preview"].(map[string]any)
	capabilities, _ := preview["capabilities"].(map[string]any)
	if capabilities == nil {
		return false, nil
	}
	bindings, _ := capabilities["bindings"].([]any)
	encoded, err := json.Marshal(inspection)
	if err != nil || len(encoded) <= 6000 {
		return false, err
	}
	inspection["truncated"] = true
	inspection["read_more"] = "Read the retained full output or call plugin_author_get_status with binding_id and/or method. Omitted methods have not been summarized."
	capabilities["bindings_total"] = len(bindings)
	capabilities["bindings"] = []any{}
	for _, raw := range bindings {
		binding, ok := raw.(map[string]any)
		if !ok {
			continue
		}
		methods, _ := binding["methods"].([]any)
		binding["methods_total"] = len(methods)
		binding["methods"] = []any{}
		previous := capabilities["bindings"].([]any)
		capabilities["bindings"] = append(previous, binding)
		encoded, err = json.Marshal(inspection)
		if err != nil {
			return false, err
		}
		if len(encoded) > 6000 {
			capabilities["bindings"] = previous
			break
		}
		for _, method := range methods {
			previous := binding["methods"].([]any)
			binding["methods"] = append(previous, method)
			encoded, err = json.Marshal(inspection)
			if err != nil {
				return false, err
			}
			if len(encoded) > 6000 {
				binding["methods"] = previous
				break
			}
		}
	}
	return true, nil
}
