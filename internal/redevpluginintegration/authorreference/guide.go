package authorreference

import (
	_ "embed"
	"fmt"

	"github.com/floegence/redevplugin/v3/pkg/agentconversation"
	"github.com/floegence/redevplugin/v3/pkg/authorguide"
	"github.com/floegence/redevplugin/v3/pkg/capabilitycontract"
)

//go:embed flower.md
var flowerGuide string

func FlowerContracts() ([]capabilitycontract.KnownContract, error) {
	contracts, err := agentconversation.SupportedContracts()
	if err != nil {
		return nil, err
	}
	var supported []capabilitycontract.KnownContract
	for _, contract := range contracts {
		switch contract.Pin.ContractVersion {
		case "1.0.0", "1.1.0", "1.2.0", "1.3.0", "1.4.0":
			supported = append(supported, contract)
		}
	}
	if len(supported) == 0 {
		return nil, fmt.Errorf("no published Flower conversation contract supported by this host")
	}
	return supported, nil
}

func Read(name, section string) (map[string]any, error) {
	return read(name, section, "")
}

func ReadMethod(name, method string) (map[string]any, error) {
	if method == "" {
		return nil, fmt.Errorf("missing author guide method")
	}
	return read(name, "methods", method)
}

func read(name, section, requested string) (map[string]any, error) {
	document, err := authorguide.Read(name)
	if err != nil {
		return nil, err
	}
	if section != "overview" && !(name == "agent-conversation" && (section == "methods" || section == "sdk")) {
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
		if section == "overview" || section == "sdk" {
			document.Methods = nil
			result["next_section"] = "methods"
			if section == "overview" {
				document.Content = flowerGuide
				result["sdk_section"] = "sdk"
			} else {
				result["host_scope"] = "Unmodified platform SDK reference. Use the overview for Redeven recipes and the methods section for this host's supported routes."
			}
		} else {
			document.Content = "Pass a listed method to read its exact declaration, effect and required permissions. Declarations are not grants."
			examples := make(map[string]authorguide.Method, len(document.Methods))
			for _, example := range document.Methods {
				examples[example.Declaration.Method] = example
			}
			document.Methods = nil
			names := make([]string, 0, len(known.Contract.Methods))
			for _, method := range known.Contract.Methods {
				example, ok := examples[method.Name]
				if !ok {
					return nil, fmt.Errorf("missing published declaration for %q", method.Name)
				}
				if requested == method.Name {
					example.Effect = method.Effect
					example.RequiredPermissions = method.RequiredPermissions
					example.ConfirmationRequired = method.Confirmation != nil && method.Confirmation.Mode == "required"
					return map[string]any{"platform_version": document.PlatformVersion, "binding": document.Binding, "method": example}, nil
				}
				names = append(names, method.Name)
			}
			if requested != "" {
				return nil, fmt.Errorf("method %q is not registered by this host", requested)
			}
			result["methods"] = names
		}
	}
	result["reference"] = document
	return result, nil
}
