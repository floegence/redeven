package redevpluginintegration

import (
	"errors"
	"strings"

	"github.com/floegence/redeven/internal/config"
	rc "github.com/floegence/redeven/internal/runtimecloud/protocol"
	"github.com/floegence/redeven/internal/session"
	"github.com/floegence/redevplugin/v3/pkg/sessionctx"
)

type pluginStorageOwner struct {
	runtimeID string
	ownerHash string
}

func selectPluginStorageOwner(runtimeID, recordedRuntime, recordedHash string, partitions []string) (pluginStorageOwner, error) {
	var owner pluginStorageOwner
	if runtimeID == "" || strings.TrimSpace(runtimeID) != runtimeID {
		return owner, errors.New("plugin storage requires the Runtime's persistent identity")
	}
	if len(partitions) > 1 {
		return owner, errors.New("plugin storage contains multiple historical environment partitions")
	}
	candidate := hashID("env", runtimeID)
	if recordedRuntime != "" || recordedHash != "" {
		if recordedRuntime != runtimeID || recordedHash == "" {
			return owner, errors.New("plugin storage binding does not match the Runtime")
		}
		candidate = recordedHash
	} else if len(partitions) == 1 {
		candidate = hashID("env", session.LocalEnvironmentEndpoint)
	}
	if len(partitions) == 1 && candidate != partitions[0] {
		return owner, errors.New("plugin storage contains an unverified historical environment partition")
	}
	return pluginStorageOwner{runtimeID: runtimeID, ownerHash: candidate}, nil
}

func (owner pluginStorageOwner) sessionContext(channel string, meta *session.Meta, cfg *config.Config) (sessionctx.Context, error) {
	if cfg == nil || cfg.LocalEnvironmentPublicID != owner.runtimeID || owner.ownerHash == "" || !cfg.CanAccessRuntimePlugins(meta) {
		return sessionctx.Context{}, sessionctx.ErrSessionRequired
	}
	if !meta.LocalAppSession && (meta.CloudSession == nil || meta.CloudSession.Issuer != cfg.CloudOrigin || meta.CloudSession.Lifetime == nil || meta.CloudSession.Lifetime.Err() != nil) {
		return sessionctx.Context{}, sessionctx.ErrSessionRequired
	}
	return owner.sessionIdentity(channel, meta)
}

func (owner pluginStorageOwner) sessionIdentity(channel string, meta *session.Meta) (sessionctx.Context, error) {
	identity, err := canonicalPluginSessionContextFromMeta(channel, meta)
	if err != nil {
		return sessionctx.Context{}, err
	}
	identity.OwnerEnvHash = owner.ownerHash
	personal := meta.PersonalOwner()
	if meta.RestoredPersonalOwner != nil || personal.User == "" {
		return sessionctx.Context{}, sessionctx.ErrSessionRequired
	}
	identity.OwnerUserHash = hashID("user", personal.User)
	if meta.LocalAppSession {
		if meta.EndpointID != session.LocalEnvironmentEndpoint || meta.NamespacePublicID != session.LocalEnvironmentNamespace || meta.CloudBinding != (rc.BindingFence{}) || meta.CloudSession != nil {
			return sessionctx.Context{}, sessionctx.ErrSessionRequired
		}
		return identity, nil
	}
	if !meta.CloudBinding.Valid() || meta.CloudBinding.RuntimePublicID != owner.runtimeID || meta.CloudBinding.EnvPublicID != meta.EndpointID || meta.CloudBinding.NamespacePublicID != meta.NamespacePublicID || meta.CloudSession == nil || meta.CloudSession.Issuer == "" {
		return sessionctx.Context{}, sessionctx.ErrSessionRequired
	}
	return identity, nil
}
