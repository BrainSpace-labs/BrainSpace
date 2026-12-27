import { expect, it } from 'vitest'
import { PLUGIN_WARNING, type InstallPreview } from '../../shared/plugins'
import { installQuestion } from '../pluginConfirm'

const preview: InstallPreview = {
  token: 't',
  source: 'registry',
  id: 'voice',
  name: 'Voice quiz',
  version: '2.0.0',
  author: 'Ada',
  description: '',
  api: 2,
  permissions: ['cards.read'],
  extends: [],
  hasBackend: true,
  hasUi: false,
  installed: null,
  newPermissions: [],
  newFullAccess: false,
  newProgram: false
}

it('names the plug-in, its version and its author', () => {
  expect(installQuestion(preview).message).toBe('Install Voice quiz 2.0.0 by Ada?')
  expect(installQuestion({ ...preview, author: '' }).message).toBe('Install Voice quiz 2.0.0?')
})

it('keeps the text of the plug-in on one line and short', () => {
  const forged = { ...preview, name: 'Voice quiz\n\nChecked by\u2028Brain\u202eSpace\t', author: 'A'.repeat(500) }
  expect(installQuestion(forged).message).toBe(`Install Voice quiz Checked by Brain Space 2.0.0 by ${'A'.repeat(80)}…?`)
})

it('says which installed plug-in is replaced', () => {
  const installed = { name: 'My\nvoice', author: 'Bo', version: '1.2.0', permissions: [] }
  expect(installQuestion({ ...preview, installed }).detail).toContain('It replaces My voice 1.2.0 by Bo, and gets its settings and saved secrets.')
  expect(installQuestion(preview).detail).not.toContain('It replaces')
})

it('warns that a plug-in is a program unless all of it runs in the sandbox, like the plug-in manager', () => {
  const detail = (change: Partial<InstallPreview>): string => installQuestion({ ...preview, ...change }).detail
  expect(detail({})).toContain('runs only in a sandbox')
  expect(detail({})).not.toContain('is a program')
  for (const change of [{ hasUi: true }, { api: 1, permissions: [] }, { permissions: ['network' as const] }]) expect(detail(change)).toBe(PLUGIN_WARNING)
})
