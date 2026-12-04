import { X509Certificate, createPrivateKey } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function developmentPluginParent(config) {
  const association = config.cloud_association;
  const binding = association?.binding;
  if (!association?.enabled || !binding || binding.state !== 'active') return;
  const region = new URL(association.region_origin);
  const id = binding.env_public_id;
  if (region.origin !== association.region_origin || region.protocol !== 'https:' || !/^[a-z0-9-]+\.redeven\.test$/.test(region.hostname) || !/^env_[a-z0-9_-]{1,59}$/.test(id)) return;
  region.hostname = `${id.replaceAll('_', '-')}.${region.hostname.replace(/\.redeven\.test$/, '.redeven-sandbox.test')}`;
  return region;
}

async function currentKeypair(directory, wildcard) {
  try {
    const identity = await readFile(path.join(directory, 'identity.pem'));
    const cert = new X509Certificate(identity);
    const key = createPrivateKey(identity);
    return cert.subjectAltName === `DNS:${wildcard}` && cert.checkPrivateKey(key) && Date.parse(cert.validFrom) <= Date.now() && Date.parse(cert.validTo) > Date.now() + 86400_000;
  } catch { return false; }
}

export async function prepareDevelopmentPluginIngress(stateRoot) {
  let config;
  try { config = JSON.parse(await readFile(path.join(stateRoot, 'local-environment', 'config.json'), 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  const parent = developmentPluginParent(config);
  if (!parent) return;
  const wildcard = `*.${parent.hostname.replace(/^env-/, 'rdp-')}`;
  const root = path.join(stateRoot, 'desktop', 'cloud-plugin-ingress', parent.host);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const deployment = JSON.stringify({ parent_origin: parent.origin, listen: '127.0.0.1:0' });
  if (await currentKeypair(root, wildcard) && await readFile(path.join(root, 'ingress.json'), 'utf8').catch(() => '') === deployment) return root;
  const ca = execFileSync('mkcert', ['-CAROOT'], { encoding: 'utf8' }).trim();
  await access(path.join(ca, 'rootCA.pem'));
  await access(path.join(ca, 'rootCA-key.pem'));
  const next = await mkdtemp(path.join(root, 'issue-'));
  try {
    execFileSync('mkcert', ['-cert-file', path.join(next, 'cert.pem'), '-key-file', path.join(next, 'key.pem'), wildcard], { stdio: ['ignore', 'ignore', 'inherit'] });
    const identity = Buffer.concat(await Promise.all(['cert.pem', 'key.pem'].map(name => readFile(path.join(next, name)))));
    await writeFile(path.join(next, 'identity.pem'), identity, { mode: 0o600 });
    await writeFile(path.join(next, 'ingress.json'), deployment, { mode: 0o600 });
    if (!await currentKeypair(next, wildcard)) throw new Error('Invalid development plugin certificate');
    for (const name of ['identity.pem', 'ingress.json']) await rename(path.join(next, name), path.join(root, name));
    return root;
  } finally { await rm(next, { recursive: true, force: true }); }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const directory = await prepareDevelopmentPluginIngress(process.argv[2]);
  if (directory) process.stdout.write(directory);
}
