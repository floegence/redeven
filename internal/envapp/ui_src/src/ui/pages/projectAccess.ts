export const cloudProviders = {
  aws: ['AWS', 'https://docs.aws.amazon.com/IAM/latest/UserGuide/id_credentials_access-keys.html'],
  aliyun: ['Alibaba Cloud', 'https://www.alibabacloud.com/help/en/ram/user-guide/create-an-accesskey-pair'],
  tencent: ['Tencent Cloud', 'https://console.cloud.tencent.com/cam/capi'],
  azure: ['Microsoft Azure', 'https://learn.microsoft.com/entra/identity-platform/howto-create-service-principal-portal'],
  google: ['Google Cloud', 'https://cloud.google.com/iam/docs/keys-create-delete'],
  cloudflare: ['Cloudflare', 'https://developers.cloudflare.com/fundamentals/api/get-started/create-token/'],
} as const;
export const databases = { postgres: ['PostgreSQL', 5432], mysql: ['MySQL', 3306], redis: ['Redis', 6379], sqlite: ['SQLite', 0] } as const;
export type AccessKind = 'account' | 'ssh' | 'database';
export type Driver = keyof typeof cloudProviders | keyof typeof databases | 'ssh';
export type SSHHost = {alias:string; host:string; user:string; port:number; identity:string};

export function parseSSHConfig(input: string): SSHHost[] {
  if (input.length > 65536 || input.includes('\0')) return [];
  const entries = new Map<string, SSHHost>();
  const defaults: SSHHost = {alias:'*',host:'',user:'',port:0,identity:''};
  let current: SSHHost[] = [defaults];
  for (const raw of input.split(/\r?\n/)) {
    const line = raw.trim().replace(/\s+#.*$/, '');
    if (!line || line.startsWith('#')) continue;
    const match = /^(\w+)(?:\s*=\s*|\s+)(.+)$/.exec(line);
    if (!match) return [];
    const directive = match[1].toLowerCase();
    const value = match[2].trim().replace(/^"(.*)"$/, '$1');
    if (['include','match','proxyjump','proxycommand','localcommand','remotecommand','hostkeyalias','hostkeyalgorithms'].includes(directive)) return [];
    if (directive === 'host') {
      current = [];
      if (value === '*') {current = [defaults,...entries.values()]; continue;}
      for (const alias of value.split(/\s+/)) {
        if (!/^[\w.:-]+$/.test(alias)) return [];
        const entry = entries.get(alias) ?? {...defaults,alias};
        current.push(entry); entries.set(alias,entry);
      }
    } else if (['hostname','user','port','identityfile'].includes(directive)) {
      if (/[%$`]/.test(value)) return [];
      for (const item of current) {
        if (directive === 'hostname') item.host ||= value;
        if (directive === 'port') {
          if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > 65535) return [];
          item.port ||= Number(value);
        }
        if (directive === 'user') item.user ||= value;
        if (directive === 'identityfile') item.identity ||= value.split(/[/\\]/).at(-1) ?? '';
      }
    }
  }
  return [...entries.values()].map(item => ({...item,host:item.host || item.alias,port:item.port || 22}));
}

const databaseSchemes: Record<string,keyof typeof databases> = {'postgres:':'postgres','postgresql:':'postgres','mysql:':'mysql','redis:':'redis','rediss:':'redis'};

export function parseDatabaseURI(value: string) {
  try {
    const url = new URL(value.trim());
    const driver = databaseSchemes[url.protocol];
    if (!driver || !url.hostname || url.hash || /[\s\\]/.test(value.trim()) || url.pathname.slice(1).includes('/')) return;
    if (url.search && !(driver === 'postgres' && /^\?sslmode=(require|verify-full)$/.test(url.search)) && !(driver === 'mysql' && url.search === '?tls=true')) return;
    const database = decodeURIComponent(url.pathname.slice(1));
    if (driver === 'redis' && !/^\d*$/.test(database)) return;
    return {driver,host:decodeURIComponent(url.hostname.replace(/^\[|\]$/g,'')),port:url.port || String(databases[driver][1]),database,user:decodeURIComponent(url.username),secret:decodeURIComponent(url.password)};
  } catch { return; }
}
