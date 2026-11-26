const { execFileSync } = require('node:child_process');
const { existsSync, readFileSync } = require('node:fs');
const path = require('node:path');

const contractPath = 'internal/runtimeservice/compatibility_contract.json';
const releaseTag = /^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/u;

function compareVersions(left, right) {
  const [, ...first] = releaseTag.exec(left);
  const [, ...second] = releaseTag.exec(right);
  const compare = (before, after) => before < after ? -1 : before > after ? 1 : 0;
  for (let index = 0; index < 3; index++) {
    const order = compare(BigInt(first[index]), BigInt(second[index]));
    if (order) return order;
  }
  if (!first[3] || !second[3]) return compare(!first[3], !second[3]);
  const before = first[3].split('.');
  const after = second[3].split('.');
  for (let index = 0; index < Math.min(before.length, after.length); index++) {
    const numericBefore = /^\d+$/u.test(before[index]);
    const numericAfter = /^\d+$/u.test(after[index]);
    const order = numericBefore && numericAfter ? compare(BigInt(before[index]), BigInt(after[index]))
      : compare(numericAfter, numericBefore) || compare(before[index], after[index]);
    if (order) return order;
  }
  return compare(before.length, after.length);
}

function verifyPublished(tag, record) {
  if (!/^\d+$/u.test(record.release_run)) throw Error(`missing release run for ${tag}`);
  const repository = process.env.GITHUB_REPOSITORY;
  if (!repository) throw Error('GITHUB_REPOSITORY is required to verify release evidence');
  const api = endpoint => JSON.parse(execFileSync('gh', ['api', `repos/${repository}/${endpoint}`], { encoding: 'utf8' }));
  const run = api(`actions/runs/${record.release_run}`);
  const release = api(`releases/tags/${tag}`);
  const commit = api(`git/commits/${record.published_commit}`);
  if (release.draft !== false || release.tag_name !== tag || run.head_branch !== tag || run.event !== 'push' ||
      run.repository?.full_name !== repository || run.path !== '.github/workflows/release.yml' || run.conclusion !== 'success' ||
      run.head_sha !== record.published_commit || commit.sha !== record.published_commit || commit.tree?.sha !== record.tree) {
    throw Error(`published evidence differs from the reviewed ${tag} release`);
  }
}

function resolveBaseline(root, current, tip, verify = false) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  if (!releaseTag.test(current)) throw Error(`invalid release tag: ${current}`);
  if (git('rev-parse', '--is-shallow-repository') !== 'false') throw Error('release comparison requires full history');
  const head = git('rev-parse', '--verify', '--end-of-options', `${tip}^{commit}`);
  const tags = git('tag', '--list', 'v*').split('\n').filter(tag => tag && tag !== current);
  const recordsPath = path.join(root, 'scripts/release_baselines.json');
  const records = existsSync(recordsPath) ? JSON.parse(readFileSync(recordsPath, 'utf8')) : {};
  const archived = Object.keys(records).filter(tag => tag !== current);
  const candidates = [...new Set([...tags, ...archived])];
  if (!candidates.length) return { tag: '', ref: '' };
  if (!candidates.every(tag => releaseTag.test(tag))) throw Error('invalid previous release version');
  candidates.sort(compareVersions);
  const tag = candidates.at(-1);
  if (compareVersions(tag, current) >= 0) throw Error(`a newer release already exists or has equal precedence to ${current}`);
  if (candidates.length > 1 && !compareVersions(tag, candidates.at(-2))) throw Error(`ambiguous previous release: ${tag}`);
  const record = records[tag];
  const ref = record ? record.history_commit : tag;
  if (record) {
    for (const field of ['history_commit', 'published_commit', 'tree']) {
      if (!/^[0-9a-f]{40}$/u.test(record[field])) throw Error(`invalid ${tag} ${field}`);
    }
    if (git('rev-parse', `${ref}^{tree}`) !== record.tree) throw Error(`history tree differs from the reviewed ${tag} release`);
    if (tags.includes(tag) && (git('rev-parse', `refs/tags/${tag}^{commit}`) !== record.published_commit || git('rev-parse', `refs/tags/${tag}^{tree}`) !== record.tree)) throw Error(`published tag identity changed for ${tag}`);
    const contract = JSON.parse(git('show', `${ref}:${contractPath}`));
    if (contract.release_review?.release_version !== tag) throw Error(`history contract does not identify ${tag}`);
    if (verify) verifyPublished(tag, record);
  }
  git('merge-base', '--is-ancestor', record ? ref : `refs/tags/${tag}`, head);
  return { tag, ref };
}

module.exports = { resolveBaseline };

if (require.main === module) {
  try {
    const { tag, ref } = resolveBaseline(process.cwd(), process.argv[2], process.argv[3] || 'HEAD', process.argv[4] === '--verify-published');
    if (tag) console.log(`${tag} ${ref}`);
  } catch (error) {
    console.error(`[release-baseline] ${error.message}`);
    process.exitCode = 1;
  }
}
