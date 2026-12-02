import test from 'node:test'
import assert from 'node:assert/strict'
import { merge, overlay, projectKey } from '../scripts/lib.mjs'
import { renderIndex } from '../scripts/memory-sync.mjs'

test('merge: objects merge, arrays union, scalars overwrite', () => {
  const local = { theme: 'light', permissions: { deny: ['Read(a)'], allow: ['Bash(ls)'] }, myKey: 1 }
  merge(local, { theme: 'dark', permissions: { deny: ['Read(a)', 'Read(b)'] } })
  assert.deepEqual(local, { theme: 'dark', permissions: { deny: ['Read(a)', 'Read(b)'], allow: ['Bash(ls)'] }, myKey: 1 })
})

test('merge: identical hook entries are not duplicated', () => {
  const hook = { hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node x push' }] }] } }
  const settings = structuredClone(hook)
  merge(settings, hook)
  assert.equal(settings.hooks.Stop.length, 1)
})

test('overlay: arrays in a local config replace instead of union', () => {
  const cfg = { delegate: { claudeArgs: ['--permission-mode', 'acceptEdits'] } }
  overlay(cfg, { delegate: { claudeArgs: ['--permission-mode', 'bypassPermissions'] } })
  assert.deepEqual(cfg.delegate.claudeArgs, ['--permission-mode', 'bypassPermissions'])
})

test('projectKey replaces every non-alphanumeric character', () => {
  if (process.platform === 'win32') assert.equal(projectKey('C:\\code\\my-app'), 'C--code-my-app')
  else assert.equal(projectKey('/Users/you/code/my-app'), '-Users-you-code-my-app')
})

test('renderIndex filters machine-only memories unless the index is shared', () => {
  const entries = [
    { file: 'a.md', name: 'a', description: 'everywhere', type: 'project', machine: '' },
    { file: 'b.md', name: 'b', description: 'only win', type: 'project', machine: 'winbox' },
    { file: 'c.md', name: 'c', description: 'rule', type: 'feedback', machine: '' },
  ]
  const own = renderIndex(entries, 'laptop', false)
  assert.match(own, /\[a\]/)
  assert.doesNotMatch(own, /\[b\]/)
  assert.ok(own.indexOf('## feedback') < own.indexOf('## project'))
  const shared = renderIndex(entries, 'laptop', true)
  assert.match(shared, /\[b\]\(b\.md\) — only win \(only on winbox\)/)
})
