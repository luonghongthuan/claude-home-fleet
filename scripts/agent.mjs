import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { spawn, spawnSync, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expandHome, home, linkDir, loadConfig, machineName, platform, projectKey, stateDir } from './lib.mjs'

const self = fileURLToPath(import.meta.url)
const runsDir = path.join(stateDir, 'runs')
const config = loadConfig()
const machine = machineName()

const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const writeJson = (f, v) => fs.writeFileSync(f, `${JSON.stringify(v, null, 2)}\n`)

function newId() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${crypto.randomBytes(2).toString('hex')}`
}

function setStatus(dir, patch) {
  const file = path.join(dir, 'status.json')
  const old = fs.existsSync(file) ? readJson(file) : {}
  writeJson(file, { ...old, ...patch, updated: new Date().toISOString() })
}

function repoPath(name) {
  const entry = config.repos?.[name]
  const p = typeof entry === 'string' ? entry : entry?.[machine]
  if (!p) throw new Error(`repo "${name}" has no path for machine "${machine}" in fleet.config.json`)
  return expandHome(p)
}

function claudeBin() {
  if (process.env.FLEET_CLAUDE_BIN) return process.env.FLEET_CLAUDE_BIN
  const local = path.join(home, '.local', 'bin', platform === 'windows' ? 'claude.exe' : 'claude')
  return fs.existsSync(local) ? local : 'claude'
}

function launchDetached(id) {
  if (platform === 'windows') {
    const task = `claude-home run ${id}`
    const ps = [
      "Get-ScheduledTask -TaskName 'claude-home run *' -ErrorAction SilentlyContinue | Where-Object State -ne 'Running' | Unregister-ScheduledTask -Confirm:$false",
      `$a = New-ScheduledTaskAction -Execute '${process.execPath}' -Argument '"${self}" run ${id}'`,
      '$s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Hours 12) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries',
      '$p = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive',
      `Register-ScheduledTask -TaskName '${task}' -Action $a -Principal $p -Settings $s -Force | Out-Null`,
      `Start-ScheduledTask -TaskName '${task}'`,
    ].join('; ')
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: ['ignore', 'ignore', 'pipe'] })
    return
  }
  spawn(process.execPath, [self, 'run', id], { detached: true, stdio: 'ignore' }).unref()
}

function enqueue(args) {
  const repo = args.repo
  if (!repo) throw new Error('missing --repo <name>')
  repoPath(repo)
  const prompt = fs.readFileSync(0, 'utf8').trim()
  if (!prompt) throw new Error('empty prompt on stdin')
  const id = newId()
  const dir = path.join(runsDir, id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'prompt.md'), `${prompt}\n`)
  writeJson(path.join(dir, 'meta.json'), { id, repo, mode: args.mode ?? 'worktree', machine, created: new Date().toISOString() })
  setStatus(dir, { id, state: 'queued', mode: args.mode ?? 'worktree', repo })
  if (!process.env.FLEET_NO_LAUNCH) launchDetached(id)
  console.log(id)
}

function sh(cmd, args, cwd, logFile) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', shell: false })
  fs.appendFileSync(logFile, `$ ${cmd} ${args.join(' ')}\n${r.stdout ?? ''}${r.stderr ?? ''}`)
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} exited ${r.status}`)
  return (r.stdout ?? '').trim()
}

function defaultBranch(repo, logFile) {
  try {
    return sh('git', ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], repo, logFile).replace(/^origin\//, '')
  } catch {
    return 'main'
  }
}

function linkWorktreeMemory(repoName, cwd) {
  const mem = config.memory
  if (!mem || mem.enabled === false || !mem.projects?.[repoName]) return
  const shared = path.join(expandHome(mem.dir), repoName)
  const target = path.join(home, '.claude', 'projects', projectKey(cwd), 'memory')
  if (fs.existsSync(shared) && !fs.existsSync(target)) linkDir(shared, target)
}

function runOne(id) {
  const dir = path.join(runsDir, id)
  const meta = readJson(path.join(dir, 'meta.json'))
  const logFile = path.join(dir, 'run.log')
  const delegate = config.delegate ?? {}
  try {
    setStatus(dir, { state: 'preparing', started: new Date().toISOString() })
    const repo = repoPath(meta.repo)
    let cwd = repo
    if (meta.mode === 'worktree') {
      const hasOrigin = sh('git', ['remote'], repo, logFile).split('\n').includes('origin')
      const base = hasOrigin ? `origin/${defaultBranch(repo, logFile)}` : 'HEAD'
      if (hasOrigin) sh('git', ['fetch', '-q', 'origin'], repo, logFile)
      cwd = path.join(stateDir, 'worktrees', `run-${id}`)
      sh('git', ['worktree', 'add', '-q', cwd, '-b', `agent/run-${id}`, base], repo, logFile)
      const setup = config.repoSetup?.[meta.repo]
      if (setup) {
        const r = spawnSync(setup, { cwd, shell: true, encoding: 'utf8' })
        fs.appendFileSync(logFile, `$ ${setup}\n${r.stdout ?? ''}${r.stderr ?? ''}`)
      }
      linkWorktreeMemory(meta.repo, cwd)
      setStatus(dir, { cwd, branch: `agent/run-${id}` })
    }
    setStatus(dir, { state: 'running', cwd })
    const footer = `\n\n---\nYou are running unattended on ${machine} (run ${id}, cwd ${cwd}). Nobody can answer questions mid-run: make reasonable calls and note them. Finish with a short summary: what you changed, the branch, tests run and their result, anything left for the user.`
    const env = { ...process.env }
    const tokenFile = path.join(home, '.config', 'claude-home', 'oauth-token')
    if (fs.existsSync(tokenFile)) env.CLAUDE_CODE_OAUTH_TOKEN = fs.readFileSync(tokenFile, 'utf8').trim()
    const prompt = fs.readFileSync(path.join(dir, 'prompt.md'), 'utf8') + footer
    const args = ['-p', '--output-format', 'json', ...(delegate.claudeArgs ?? [])]
    const bin = claudeBin()
    const [exe, exeArgs] = bin.endsWith('.mjs') ? [process.execPath, [bin, ...args]] : [bin, args]
    const r = spawnSync(exe, exeArgs, { cwd, env, input: prompt, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, windowsHide: true })
    fs.writeFileSync(path.join(dir, 'result.json'), r.stdout ?? '')
    fs.writeFileSync(path.join(dir, 'stderr.log'), `${r.stderr ?? ''}${r.error ? `\n${r.error.message}` : ''}`)
    const out = JSON.parse(r.stdout)
    fs.writeFileSync(path.join(dir, 'result.md'), `${out.result ?? ''}\n`)
    setStatus(dir, {
      state: out.is_error ? 'failed' : 'done',
      finished: new Date().toISOString(),
      exit: r.status,
      session_id: out.session_id,
      cost_usd: out.total_cost_usd,
      turns: out.num_turns,
    })
  } catch (e) {
    setStatus(dir, { state: 'failed', finished: new Date().toISOString(), error: e.message })
  }
}

function list(n = 15) {
  if (!fs.existsSync(runsDir)) return
  for (const id of fs.readdirSync(runsDir).sort().reverse().slice(0, n)) {
    const dir = path.join(runsDir, id)
    const s = fs.existsSync(path.join(dir, 'status.json')) ? readJson(path.join(dir, 'status.json')) : {}
    const first = (fs.readFileSync(path.join(dir, 'prompt.md'), 'utf8').split('\n')[0] ?? '').slice(0, 60)
    console.log(`${id}  ${String(s.state ?? '?').padEnd(9)} ${String(s.mode ?? '').padEnd(8)} ${String(s.repo ?? '').padEnd(12)} ${first}`)
  }
}

function show(id) {
  const dir = path.join(runsDir, id)
  if (!fs.existsSync(dir)) throw new Error(`no run ${id}`)
  console.log(fs.readFileSync(path.join(dir, 'status.json'), 'utf8').trim())
  const result = path.join(dir, 'result.md')
  if (fs.existsSync(result)) console.log(`--- result\n${fs.readFileSync(result, 'utf8').trim()}`)
  const err = path.join(dir, 'stderr.log')
  if (fs.existsSync(err)) {
    const tail = fs.readFileSync(err, 'utf8').trim().split('\n').slice(-5).join('\n')
    if (tail) console.log(`--- stderr (tail)\n${tail}`)
  }
}

function parseArgs(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i].startsWith('--')) out[argv[i].slice(2)] = argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? true : argv[++i]
    else out._.push(argv[i])
  }
  return out
}

const [cmd, ...rest] = process.argv.slice(2)
const args = parseArgs(rest)
try {
  if (cmd === 'enqueue') enqueue(args)
  else if (cmd === 'run') runOne(args._[0])
  else if (cmd === 'list') list(Number(args.n ?? 15))
  else if (cmd === 'show') show(args._[0])
  else {
    console.error('usage: node agent.mjs enqueue --repo <name> [--mode worktree|here] < prompt | run <id> | list [--n 15] | show <id>')
    process.exitCode = 1
  }
} catch (e) {
  console.error(`agent: ${e.message}`)
  process.exitCode = 1
}
