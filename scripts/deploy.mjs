// Deploy the web app to Cloudflare Pages (project nb14-rwa, RWA account) the safe way, every time:
//   node scripts/deploy.mjs           build, deploy, then confirm the live site serves what was built
//   node scripts/deploy.mjs --check   run every safety check but do not deploy
// Refuses to run unless: on main, no uncommitted tracked changes, main equals origin/main, tests and build pass,
// and wrangler is signed in as the RWA account. Installed copies pick the new version up by themselves
// (see web/src/lib/updates.ts), so this is all a release takes.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const WEB = join(ROOT, 'web')
const PROJECT = 'nb14-rwa'
const SITE = 'https://nb14-rwa.pages.dev'
const RWA_EMAIL = 'nb14.rwa@gmail.com'
const check = process.argv.includes('--check')

function run(cmd, args, cwd = ROOT, opts = {}) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', shell: process.platform === 'win32', ...opts })
  return { ok: r.status === 0, out: `${r.stdout ?? ''}${r.stderr ?? ''}`.trim(), status: r.status }
}
function fail(msg) { console.error(`\nSTOP: ${msg}`); process.exit(1) }
function step(msg) { console.log(`\n== ${msg}`) }

step('Git: on main, clean, and up to date')
const branch = run('git', ['branch', '--show-current']).out
if (branch !== 'main') fail(`you are on "${branch}". Deploy from main after merging.`)
if (run('git', ['status', '--porcelain', '--untracked-files=no']).out) fail('there are uncommitted changes to tracked files.')
// The repo belongs to the RWA GitHub account; use gh's login for this one command so a cached other login cannot interfere.
const ghHelper = ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']
let fetched = run('git', [...ghHelper, 'fetch', 'origin', 'main', '-q'])
if (!fetched.ok) fetched = run('git', ['fetch', 'origin', 'main', '-q'])
if (!fetched.ok) fail(`could not fetch origin/main to confirm it is up to date:\n${fetched.out}`)
const head = run('git', ['rev-parse', 'HEAD']).out
const remote = run('git', ['rev-parse', 'origin/main']).out
if (head !== remote) fail(`local main (${head.slice(0, 7)}) differs from origin/main (${remote.slice(0, 7)}). Pull or push first.`)
console.log(`main is ${head.slice(0, 7)}, same as origin/main.`)

step('Tests and build')
if (!run('npm', ['test'], WEB).ok) fail('web tests failed.')
const build = run('npm', ['run', 'build'], WEB)
if (!build.ok) fail(`build failed:\n${build.out.slice(-1500)}`)
console.log('tests and build passed.')

step('Cloudflare identity')
const who = run('npx', ['wrangler', 'whoami'], WEB)
if (!who.ok || !who.out.includes(RWA_EMAIL)) fail(`wrangler is not signed in as ${RWA_EMAIL}. Not deploying.`)
console.log(`signed in as ${RWA_EMAIL}.`)

if (check) { console.log('\n--check: all safety checks passed. Nothing deployed.'); process.exit(0) }

step(`Deploy to ${PROJECT}`)
const dep = run('npx', ['wrangler', 'pages', 'deploy', 'dist', '--project-name', PROJECT, '--branch', 'main', '--commit-dirty=true'], WEB)
console.log(dep.out.split('\n').slice(-4).join('\n'))
if (!dep.ok) fail('wrangler deploy failed.')

step('Confirm the live site serves this build')
const assets = (html) => [...html.matchAll(/assets\/index-[A-Za-z0-9_-]+\.(?:js|css)/g)].map((m) => m[0]).sort().join(',')
const built = assets(readFileSync(join(WEB, 'dist', 'index.html'), 'utf8'))
let live = ''
for (let i = 0; i < 12; i++) {
  try { live = assets(await (await fetch(`${SITE}/?cb=${Date.now()}`, { cache: 'no-store' })).text()) } catch { live = '' }
  if (live === built) break
  await new Promise((r) => setTimeout(r, 5000))
}
if (live !== built) fail(`the live site is not serving the new build yet.\n built: ${built}\n live:  ${live || '(unreachable)'}`)
console.log(`live site serves ${built}\nDone. Installed apps will update themselves the next time they are opened.`)
