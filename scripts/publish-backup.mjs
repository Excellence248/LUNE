// Copies an encrypted backup into a PRIVATE GitHub repository (a different one from the Lune code), commits and pushes it.
//
//   node scripts/publish-backup.mjs <folder of your private backup repo> [--backup backups/<date>]
//
// Setup, once: on GitHub create a new repository set to PRIVATE (for example "lune-backups"), then clone it next to
// this project:   git clone https://github.com/<you>/lune-backups.git ../lune-backups
//
// Safety checks (it refuses and changes nothing if any fails): the folder is a Git repository that is not this one;
// GitHub says the repository is not public; and every file being copied is a locked .enc file.
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const args = process.argv.slice(2);
const target = args.find((arg, index) => !arg.startsWith('--') && args[index - 1] !== '--backup');
if (!target) { console.error('Usage: node scripts/publish-backup.mjs <folder of your private backup repo> [--backup backups/<date>]'); process.exitCode = 2; throw new Error('missing folder'); }

const git = (cwd, ...rest) => spawnSync('git', rest, { cwd, encoding: 'utf8' });
class Stop extends Error {}
const fail = message => { throw new Stop(message); };

try {
const repo = resolve(target);
if (!existsSync(`${repo}/.git`)) fail(`${repo} is not a Git repository. Clone your private repository there first.`);
if (repo === resolve('.')) fail('That is the Lune code repository. Use a separate, private repository for backups.');

const origin = git(repo, 'remote', 'get-url', 'origin').stdout.trim();
const match = /github\.com[/:]([^/]+)\/([^/.]+?)(?:\.git)?$/.exec(origin);
if (!match) fail('The repository’s "origin" is not a GitHub address, so I cannot check that it is private.');
const [, owner, name] = match;
if (`${owner}/${name}`.toLowerCase() === 'excellence248/lune') fail('That is the public Lune code repository.');

// Ask GitHub without signing in: a private repository answers "not found", a public one answers with its details.
const answer = await fetch(`https://api.github.com/repos/${owner}/${name}`, { headers: { 'User-Agent': 'lune-backup-check', Accept: 'application/vnd.github+json' } }).catch(() => null);
if (!answer) fail('Could not reach GitHub to check that the repository is private. Check your connection and try again.');
if (answer.status === 200) {
  const info = await answer.json();
  if (!info.private) fail(`${owner}/${name} is PUBLIC. Anyone could download the backup. On GitHub open it, go to Settings, then Danger Zone, and choose "Change visibility" to Private. Then run this again.`);
} else if (answer.status !== 404) {
  fail(`GitHub answered ${answer.status} when checking ${owner}/${name} (you may have hit its limit). Wait a few minutes and try again.`);
}

const flag = args.indexOf('--backup');
let source = flag >= 0 ? args[flag + 1] : null;
if (!source) {
  const all = existsSync('backups') ? readdirSync('backups').filter(d => /^\d{4}-\d\d-\d\dT/.test(d)).sort() : [];
  if (!all.length) fail('No backups found in the backups folder. Run scripts/backup-database.mjs first.');
  source = `backups/${all[all.length - 1]}`;
}
const files = readdirSync(source);
if (!files.length) fail(`${source} is empty.`);
const unlocked = files.filter(file => !file.endsWith('.enc'));
if (unlocked.length) fail(`${source} contains files that are not locked: ${unlocked.join(', ')}. Nothing was copied.`);

const dest = `${repo}/${basename(source)}`;
mkdirSync(dest, { recursive: true });
for (const file of files) copyFileSync(`${source}/${file}`, `${dest}/${file}`);

git(repo, 'add', basename(source));
const commit = git(repo, 'commit', '-m', `Encrypted backup ${basename(source)}`);
if (commit.status !== 0) fail(`Could not commit: ${(commit.stderr || commit.stdout).trim().split('\n')[0]}`);
const push = git(repo, 'push', 'origin', 'HEAD');
if (push.status !== 0) fail(`Committed, but the push failed (you may need to sign in to GitHub): ${(push.stderr || '').trim().split('\n').slice(-1)[0]}`);
console.log(`Done: ${files.length} locked files from ${source} are now in the private repository ${owner}/${name}.`);

} catch (error) {
  if (!(error instanceof Stop)) throw error;
  console.error(`\nStopped: ${error.message}`);
  process.exitCode = 1;
}
