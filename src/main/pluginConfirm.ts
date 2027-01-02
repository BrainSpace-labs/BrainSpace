import { PLUGIN_WARNING, replacementNote, runsOnlyInSandbox, type InstallPreview } from '../shared/plugins'

const MAX_SHOWN = 80
const SANDBOX_NOTE = 'It runs only in a sandbox and can do only what the plug-in manager lists. BrainSpace has not checked it. Install it only if you trust who made it.'

function oneLine(text: string): string {
  const characters = [...text.replace(/[\p{C}\p{Z}]+/gu, ' ').trim()]
  return characters.length > MAX_SHOWN ? `${characters.slice(0, MAX_SHOWN).join('')}…` : characters.join('')
}

export function installQuestion(preview: InstallPreview): { message: string; detail: string } {
  const { name, version, author, installed } = preview
  const note = runsOnlyInSandbox(preview) ? SANDBOX_NOTE : PLUGIN_WARNING
  const replaced = installed && replacementNote({ name: oneLine(installed.name), version: oneLine(installed.version), author: oneLine(installed.author) })
  return {
    message: `Install ${oneLine(name)} ${oneLine(version)}${author ? ` by ${oneLine(author)}` : ''}?`,
    detail: replaced ? `${replaced}\n\n${note}` : note
  }
}
