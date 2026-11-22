package authorreference

import (
	"fmt"

	"github.com/floegence/redevplugin/v3/pkg/agentconversation"
	"github.com/floegence/redevplugin/v3/pkg/authorguide"
	"github.com/floegence/redevplugin/v3/pkg/capabilitycontract"
)

func FlowerContracts() ([]capabilitycontract.KnownContract, error) {
	contracts, err := agentconversation.SupportedContracts()
	if err != nil {
		return nil, err
	}
	var supported []capabilitycontract.KnownContract
	for _, contract := range contracts {
		switch contract.Pin.ContractVersion {
		case "1.0.0", "1.1.0", "1.2.0", "1.3.0":
			supported = append(supported, contract)
		}
	}
	if len(supported) == 0 {
		return nil, fmt.Errorf("no published Flower conversation contract supported by this host")
	}
	return supported, nil
}

func Read(name, section string) (map[string]any, error) {
	document, err := authorguide.Read(name)
	if err != nil {
		return nil, err
	}
	if section != "overview" && !(name == "agent-conversation" && section == "methods") {
		return nil, fmt.Errorf("unknown author guide section %q for %q", section, name)
	}
	result := map[string]any{}
	if name == "agent-conversation" {
		contracts, err := FlowerContracts()
		if err != nil {
			return nil, err
		}
		known := contracts[0]
		document.Binding.Contract = known.Pin
		if section == "overview" {
			document.Methods = nil
			result["next_section"] = "methods"
			result["host_scope"] = "The overview covers the upstream SDK, including features not available in Redeven. Use only the routes listed by this host's methods section."
		} else {
			document.Content = "Method declarations for this host's contract. Declarations are not grants."
			examples := make(map[string]authorguide.Method, len(document.Methods))
			for _, example := range document.Methods {
				examples[example.Declaration.Method] = example
			}
			document.Methods = nil
			for _, method := range known.Contract.Methods {
				example, ok := examples[method.Name]
				if !ok {
					return nil, fmt.Errorf("missing published declaration for %q", method.Name)
				}
				example.Effect = method.Effect
				example.RequiredPermissions = method.RequiredPermissions
				example.ConfirmationRequired = method.Confirmation != nil && method.Confirmation.Mode == "required"
				document.Methods = append(document.Methods, example)
			}
		}
	}
	result["reference"] = document
	return result, nil
}
