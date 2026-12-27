import { PLUGIN_WARNING, runsOnlyInSandbox, type InstallPreview } from '../shared/plugins'

const MAX_SHOWN = 80
const SANDBOX_NOTE = 'It runs only in a sandbox and can do only what the plug-in manager lists. BrainSpace has not checked it. Install it only if you trust who made it.'

function oneLine(text: string): string {
  const characters = [...text.replace(/[\p{C}\p{Z}]+/gu, ' ').trim()]
  return characters.length > MAX_SHOWN ? `${characters.slice(0, MAX_SHOWN).join('')}…` : characters.join('')
}

const titleOf = ({ name, version, author }: Pick<InstallPreview, 'name' | 'version' | 'author'>): string =>
  `${oneLine(name)} ${oneLine(version)}${author ? ` by ${oneLine(author)}` : ''}`

export function installQuestion(preview: InstallPreview): { message: string; detail: string } {
  return {
    message: `Install ${titleOf(preview)}?`,
    detail: runsOnlyInSandbox(preview) ? SANDBOX_NOTE : PLUGIN_WARNING
  }
}
