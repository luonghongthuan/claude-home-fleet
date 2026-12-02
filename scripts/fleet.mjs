import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { loadConfig, repoDir } from './lib.mjs'

const config = loadConfig()
const agentLocal = path.join(repoDir, 'scripts', 'agent.mjs')

function usage() {
  console.log(`fleet: share one Claude Code setup across your machines and hand work between them

  fleet delegate <host> <repo> [--here] "task"   start an unattended run on <host> (worktree by default)
  fleet delegate <host> <repo> [--here] -f prompt.md
  fleet runs <host> [<id>]                       list recent runs, or show one
  fleet sync                                     pull this repo (git or Google Drive) and reinstall
  fleet hosts                                    list hosts from fleet.config.json

  <host> "local" runs on this machine without SSH.`)
}

function agent(hostName, args, input) {
  if (hostName === 'local') return spawnSync(process.execPath, [agentLocal, ...args], { input, stdio: [input ? 'pipe' : 'ignore', 'inherit', 'inherit'] })
  const host = config.hosts?.[hostName]
  if (!host) {
    console.error(`unknown host "${hostName}"; add it to hosts in fleet.config.json`)
    process.exit(1)
  }
  const remote = `${host.fleetDir.replace(/\/$/, '')}/scripts/agent.mjs`
  return spawnSync('ssh', ['-o', 'BatchMode=yes', host.ssh, 'node', remote, ...args], { input, stdio: [input ? 'pipe' : 'ignore', 'inherit', 'inherit'] })
}

function delegate(argv) {
  const [hostName, repo, ...rest] = argv
  if (!hostName || !repo || rest.length === 0) return usage()
  let mode = 'worktree'
  const words = []
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--here') mode = 'here'
    else if (rest[i] === '-f') words.push(fs.readFileSync(rest[++i], 'utf8'))
    else words.push(rest[i])
  }
  const r = agent(hostName, ['enqueue', '--repo', repo, '--mode', mode], words.join(' '))
  if (r.status === 0) console.log(`check with: fleet runs ${hostName} <id>`)
  process.exitCode = r.status ?? 1
}

function runs([hostName, id]) {
  if (!hostName) return usage()
  process.exitCode = agent(hostName, id ? ['show', id] : ['list']).status ?? 1
}

function sync() {
  const backend = config.sync?.backend ?? 'git'
  const step = (cmd, args) => {
    console.log(`$ ${cmd} ${args.join(' ')}`)
    const r = spawnSync(cmd, args, { stdio: 'inherit' })
    if (r.status !== 0) process.exit(r.status ?? 1)
  }
  if (backend === 'git') step('git', ['-C', repoDir, 'pull', '--ff-only'])
  else if (config.sync?.drive?.rcloneRemote) step('rclone', ['bisync', config.sync.drive.rcloneRemote, repoDir, '--resilient', '--recover', '--conflict-resolve', 'newer', '--exclude', '.git/**', '--exclude', 'fleet.config.local.json'])
  else console.log('drive: Google Drive for desktop keeps this folder in sync; reinstalling only')
  step(process.execPath, [path.join(repoDir, 'scripts', 'install.mjs')])
}

function hosts() {
  for (const [name, h] of Object.entries(config.hosts ?? {})) console.log(`${name.padEnd(12)} ${h.os.padEnd(8)} ssh ${h.ssh.padEnd(14)} ${h.fleetDir}`)
}

const [cmd, ...rest] = process.argv.slice(2)
if (cmd === 'delegate') delegate(rest)
else if (cmd === 'runs') runs(rest)
else if (cmd === 'sync') sync()
else if (cmd === 'hosts') hosts()
else usage()
