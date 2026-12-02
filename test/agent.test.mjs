import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const agent = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'scripts', 'agent.mjs')

function sandbox() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-'))
  const home = path.join(root, 'home')
  const repo = path.join(root, 'demo')
  fs.mkdirSync(home)
  fs.mkdirSync(repo)
  fs.writeFileSync(path.join(home, '.claude-home-machine'), 'testbox')
  const git = (...a) => execFileSync('git', ['-C', repo, ...a], { stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(repo, 'README.md'), 'demo\n')
  git('add', 'README.md')
  git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'init')
  const fake = path.join(root, 'fake-claude.mjs')
  fs.writeFileSync(fake, `import fs from 'node:fs'
const prompt = fs.readFileSync(0, 'utf8')
fs.writeFileSync('touched.txt', 'ok')
console.log(JSON.stringify({ is_error: false, result: 'did: ' + prompt.split('\\n')[0] + ' args=' + process.argv.slice(2).join(' '), session_id: 's1', total_cost_usd: 0.01, num_turns: 2 }))
`)
  const local = path.join(root, 'local.json')
  fs.writeFileSync(local, JSON.stringify({ memory: { enabled: false }, repos: { demo: { testbox: repo } }, repoSetup: {}, delegate: { claudeArgs: ['--max-turns', '3'] } }))
  const env = { ...process.env, HOME: home, USERPROFILE: home, FLEET_CONFIG_LOCAL: local, FLEET_CLAUDE_BIN: fake, FLEET_NO_LAUNCH: '1' }
  return { home, repo, env }
}

function runAgent(env, args, input) {
  const r = spawnSync(process.execPath, [agent, ...args], { env, input, encoding: 'utf8' })
  assert.equal(r.status, 0, r.stderr)
  return r.stdout.trim()
}

test('worktree run: branch created, result and status written, repo untouched', () => {
  const { home, repo, env } = sandbox()
  const id = runAgent(env, ['enqueue', '--repo', 'demo', '--mode', 'worktree'], 'add a feature')
  runAgent(env, ['run', id])
  const dir = path.join(home, '.claude-home', 'runs', id)
  const status = JSON.parse(fs.readFileSync(path.join(dir, 'status.json'), 'utf8'))
  assert.equal(status.state, 'done')
  assert.equal(status.branch, `agent/run-${id}`)
  assert.equal(status.cost_usd, 0.01)
  assert.match(fs.readFileSync(path.join(dir, 'result.md'), 'utf8'), /did: add a feature args=-p --output-format json --max-turns 3/)
  assert.ok(fs.existsSync(path.join(status.cwd, 'touched.txt')))
  assert.ok(!fs.existsSync(path.join(repo, 'touched.txt')))
  assert.match(runAgent(env, ['list']), new RegExp(`${id}\\s+done`))
})

test('here run works in the repo itself', () => {
  const { home, repo, env } = sandbox()
  const id = runAgent(env, ['enqueue', '--repo', 'demo', '--mode', 'here'], 'read only')
  runAgent(env, ['run', id])
  const status = JSON.parse(fs.readFileSync(path.join(home, '.claude-home', 'runs', id, 'status.json'), 'utf8'))
  assert.equal(status.state, 'done')
  assert.equal(fs.realpathSync(status.cwd), fs.realpathSync(repo))
})

test('unknown repo is refused before anything is queued', () => {
  const { env } = sandbox()
  const r = spawnSync(process.execPath, [agent, 'enqueue', '--repo', 'nope'], { env, input: 'x', encoding: 'utf8' })
  assert.equal(r.status, 1)
  assert.match(r.stderr, /repo "nope" has no path for machine "testbox"/)
})
