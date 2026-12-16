package automation

import (
	"github.com/floegence/redeven/internal/config"
	rc "github.com/floegence/redeven/internal/runtimecloud/protocol"
	"github.com/floegence/redeven/internal/session"
)

type Publisher struct {
	Owner       Owner            `json:"owner"`
	Runtime     string           `json:"runtime"`
	User        string           `json:"user"`
	Environment string           `json:"environment"`
	Binding     *rc.BindingFence `json:"binding,omitempty"`
	Issuer      string           `json:"issuer,omitempty"`
	PublicKey   string           `json:"public_key,omitempty"`
	Channel     string           `json:"channel,omitempty"`
}

func PublicationAuthority(meta *session.Meta, configPath string) (GrantAuthority, error) {
	owner, err := OwnerFromSession(meta)
	if err != nil {
		return GrantAuthority{}, ErrUnauthorized
	}
	return PublicationAuthorityForOwner(meta, configPath, owner)
}

func PublicationAuthorityForOwner(meta *session.Meta, configPath string, owner Owner) (GrantAuthority, error) {
	identity, err := OwnerFromSession(meta)
	if err != nil || !owner.valid() || identity.User != owner.User || identity.Environment != owner.Environment || owner.ProjectID != "" && meta.PersonalOwner().Namespace != owner.Namespace || !meta.CanWrite || !meta.CanExecute || meta.RestoredPersonalOwner != nil || meta.NamespacePublicID == "" || meta.FloeApp == "" {
		return GrantAuthority{}, ErrUnauthorized
	}
	authority := GrantAuthority{Namespace: meta.NamespacePublicID, App: meta.FloeApp, Read: true, Write: true, Execute: true}
	cfg, err := config.Load(configPath)
	if err != nil {
		return GrantAuthority{}, ErrUnauthorized
	}
	if !meta.LocalAppSession && meta.CloudSession == nil && meta.CloudBinding == (rc.BindingFence{}) {
		if !StandaloneOwner(cfg, owner) {
			return GrantAuthority{}, ErrUnauthorized
		}
		return authority, nil
	}
	runtimeID, current := cfg.SessionRuntimeID(meta)
	if !current {
		return GrantAuthority{}, ErrUnauthorized
	}
	publisher := &Publisher{Owner: owner, Runtime: runtimeID, User: meta.UserPublicID, Environment: meta.EndpointID}
	if !meta.LocalAppSession {
		if meta.CloudSession == nil || meta.CloudSession.Lifetime == nil || meta.CloudSession.Lifetime.Err() != nil || meta.CloudSession.Issuer != cfg.CloudOrigin {
			return GrantAuthority{}, ErrUnauthorized
		}
		binding := meta.CloudBinding
		publisher.Binding = &binding
		publisher.Issuer = meta.CloudSession.Issuer
		publisher.PublicKey = cfg.CloudAssociation.PublicKeyB64u
		publisher.Channel = meta.ChannelID
	}
	authority.Publisher = publisher
	return authority, nil
}

func StandaloneOwner(cfg *config.Config, owner Owner) bool {
	return cfg != nil && owner.valid() && owner.Environment != session.LocalEnvironmentEndpoint && owner.Environment == cfg.LocalEnvironmentPublicID && cfg.CloudAssociation == nil && cfg.CloudID == "" && cfg.EnvironmentID == ""
}

func (publisher Publisher) Current(cfg *config.Config, owner Owner, authority GrantAuthority, local *session.Meta, resolve func(string) (*session.Meta, bool)) bool {
	if cfg == nil || publisher.Runtime == "" || cfg.LocalEnvironmentPublicID != publisher.Runtime || publisher.Owner != owner || !owner.valid() {
		return false
	}
	if publisher.Binding == nil {
		return local != nil && publisher.User == local.UserPublicID && publisher.Environment == local.EndpointID && owner.Environment == local.EndpointID && authority.Namespace == local.NamespacePublicID && authority.App == local.FloeApp && publisher.Channel == "" && publisher.Issuer == ""
	}
	if resolve == nil || publisher.Channel == "" || cfg.CloudOrigin != publisher.Issuer || cfg.CloudAssociation == nil || cfg.CloudAssociation.PublicKeyB64u != publisher.PublicKey {
		return false
	}
	meta, ok := resolve(publisher.Channel)
	if !ok || meta == nil || meta.LocalAppSession || meta.RestoredPersonalOwner != nil || meta.ChannelID != publisher.Channel || meta.CloudBinding != *publisher.Binding || meta.CloudSession == nil || meta.CloudSession.Lifetime == nil || meta.CloudSession.Lifetime.Err() != nil || meta.CloudSession.Issuer != publisher.Issuer {
		return false
	}
	liveOwner, err := OwnerFromSession(meta)
	if err == nil && owner.ProjectID != "" {
		if meta.PersonalOwner().Namespace != owner.Namespace {
			return false
		}
		liveOwner.Namespace, liveOwner.ProjectID = owner.Namespace, owner.ProjectID
	}
	_, current := cfg.SessionRuntimeID(meta)
	return current && err == nil && liveOwner == owner && meta.CanWrite && meta.CanExecute && meta.UserPublicID == publisher.User && meta.EndpointID == publisher.Environment && meta.NamespacePublicID == authority.Namespace && meta.FloeApp == authority.App
}
