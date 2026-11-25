/** Gateway v6 is the device attachment and multi-endpoint access contract. */
export const GATEWAY_PROTOCOL_VERSION = 'redeven-gateway-v6' as const;
/** Frozen at the reviewed v6 host-authority contract; unrelated Runtime changes do not bump it. */
export const GATEWAY_COMPATIBILITY_EPOCH = 70;
export const GATEWAY_ACCESS_STREAM = 'redeven.gateway.access.https.v6';

export type GatewayEndpointScope = 'lan' | 'overlay' | 'public';
export type GatewayEndpoint = Readonly<{
  endpoint_id: string;
  address: string;
  scope: GatewayEndpointScope;
  priority: number;
}>;

export type GatewayPermissions = Readonly<{
  access: boolean;
  manage_attachments: boolean;
  manage_network: boolean;
}>;
export type GatewayHookStatus = 'not_configured' | 'configured' | 'invalid';
export type GatewayHookStatuses = Readonly<Record<'attachment.admit' | 'access.open' | 'egress.open', GatewayHookStatus>>;
export type GatewayEgressPermission = 'inherit' | 'allow' | 'deny';
export type GatewayPolicy = Readonly<{
  revision: number;
  default_egress_allowed: boolean;
  destinations: readonly string[];
}>;
export type RuntimeAttachment = Readonly<{
  attachment_id: string;
  runtime_public_id: string;
  attachment_version: number;
  display_name: string;
  state: 'active' | 'removed';
  connected: boolean;
  last_seen_at_unix_ms: number;
  egress_permission: GatewayEgressPermission;
  effective_egress_allowed: boolean;
  metadata: Readonly<{ hostname: string; os: string; arch: string; version: string }>;
}>;
export type GatewayInvitationCodeDelivery = Readonly<{
 protocol_version: typeof GATEWAY_PROTOCOL_VERSION; invitation_id: string; gateway_id: string; gateway_name: string;
 gateway_public_key: string; share_address: string; share_addresses: readonly string[]; code: string;
 issued_at_unix_ms: number; expires_at_unix_ms: number; signature: string;
}>;
export type RuntimeAttachmentService = Readonly<{
  revision: number;
  origin: string;
  certificate_pem: string;
  certificate_sha256: string;
  expires_at_unix_ms: number;
  signature: string;
}>;
export type RuntimeAttachmentDelegation = Readonly<{
  protocol_version: typeof GATEWAY_PROTOCOL_VERSION;
  gateway_id: string;
  attachment_id: string;
  runtime_public_id: string;
  public_key_b64u: string;
  invitation_id: string;
  consented_at_unix_ms: number;
  manage_access: boolean;
  signature: string;
}>;
export type RuntimeAttachmentOffer = Readonly<{
  protocol_version: typeof GATEWAY_PROTOCOL_VERSION;
  channel_id: string;
  attachment_id: string;
  attachment_version: number;
  generation: number;
  artifact: unknown;
  service: RuntimeAttachmentService;
  delegation: RuntimeAttachmentDelegation;
  expires_at_unix_ms: number;
}>;
export type RuntimeAttachmentOperationResult = Readonly<{
  attachment_id: string;
  member?: RuntimeAttachment;
  error_code?: string;
}>;

export type RuntimeAttachmentServiceResponse = Pick<RuntimeAttachmentOffer, 'protocol_version' | 'attachment_id' | 'attachment_version' | 'service' | 'delegation'>;

export type GatewayClientAccessCode = Readonly<{ access_code: string; expires_at_unix_ms: number }>;
export type GatewayAuthorizedClient = Readonly<{
 client_key_id: string; client_name: string; paired_at_unix_ms: number;
 last_verified_at_unix_ms: number; revoked_at_unix_ms: number;
}>;

export type GatewayNetworkSettings = Readonly<{
 forwarded_origins?: Readonly<Record<string,string>>;
 listen_addresses: readonly string[];
 allowed_hosts: readonly string[];
 endpoints: readonly GatewayEndpoint[];
}>;
