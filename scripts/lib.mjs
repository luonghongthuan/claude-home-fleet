import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const repoDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
export const home = os.homedir()
export const platform = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux'
export const claudeDir = path.join(home, '.claude')
export const stateDir = path.join(home, '.claude-home')

export function machineName() {
  const file = path.join(home, '.claude-home-machine')
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim()
  return platform
}

export function expandHome(p) {
  return p.startsWith('~/') || p === '~' ? path.join(home, p.slice(2)) : p
}

export function loadConfig() {
  const local = process.env.FLEET_CONFIG_LOCAL || path.join(repoDir, 'fleet.config.local.json')
  const base = JSON.parse(fs.readFileSync(path.join(repoDir, 'fleet.config.json'), 'utf8'))
  return fs.existsSync(local) ? overlay(base, JSON.parse(fs.readFileSync(local, 'utf8'))) : base
}

export function isObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

export function overlay(target, source) {
  for (const [key, value] of Object.entries(source)) {
    if (isObject(value) && isObject(target[key])) overlay(target[key], value)
    else target[key] = structuredClone(value)
  }
  return target
}

export function merge(target, source) {
  for (const [key, value] of Object.entries(source)) {
    if (isObject(value) && isObject(target[key])) merge(target[key], value)
    else if (Array.isArray(value) && Array.isArray(target[key])) {
      const seen = new Set(target[key].map((x) => JSON.stringify(x)))
      for (const item of value) if (!seen.has(JSON.stringify(item))) target[key].push(item)
    } else target[key] = structuredClone(value)
  }
  return target
}

export function projectKey(dir) {
  return path.resolve(dir).replace(/[^A-Za-z0-9]/g, '-')
}

export function linkDir(source, target) {
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.symlinkSync(source, target, platform === 'windows' ? 'junction' : 'dir')
}

export function samePath(a, b) {
  try {
    return fs.realpathSync(a) === fs.realpathSync(b)
  } catch {
    return false
  }
}

export function forwardSlashes(p) {
  return p.split(path.sep).join('/')
}
