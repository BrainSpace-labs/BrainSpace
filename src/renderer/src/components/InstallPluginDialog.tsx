import { useState } from 'react'
import { TriangleAlertIcon } from 'lucide-react'
import { EXTENSION_POINTS, permissionLabel, PLUGIN_WARNING, replacementNote, runsOnlyInSandbox, type InstallPreview, type InstallResult, type InstallSource } from '../../../shared/plugins'
import styles from '../css/InstallPluginDialog.module.css'
import { useRun } from '../hooks'
import type { Notify } from '../util'
import { Modal } from './Modal'
import { Alert, AlertDescription } from './shadcn/alert'
import { PluginPermissions } from './PluginPermissions'

const SOURCES: Record<InstallSource, string> = {
  registry: 'From the BrainSpace plug-in registry. The file is the one listed there, which does not make it safe.',
  local: 'From this computer. BrainSpace does not know where it came from.'
}

/** The last look at an unpacked plug-in: nothing of it has run, and nothing is installed until the user agrees. */
export function InstallPluginDialog({
  preview,
  notify,
  onInstalled,
  onClose
}: {
  preview: InstallPreview
  notify: Notify
  onInstalled: (result: InstallResult) => void
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const run = useRun(notify)
  const { installed, newPermissions, newFullAccess, newProgram, inPlace } = preview
  const replacesAnother = installed && !inPlace && (installed.name !== preview.name || installed.author !== preview.author)
  const limited = runsOnlyInSandbox(preview)
  const added = [...(newProgram ? ['Its script is an ordinary program'] : []), ...(newFullAccess ? ['Full access to the decks, cards and notes in BrainSpace'] : []), ...newPermissions.map((p) => permissionLabel(p))]

  const cancel = (): void => {
    if (busy) return
    void run(() => window.api.pluginDiscardStaged(preview.token)).finally(onClose)
  }
  const install = (): void => {
    setBusy(true)
    void run(async () => {
      const result = await window.api.pluginInstall(preview.token)
      if (result) onInstalled(result)
      onClose()
    }).finally(() => setBusy(false))
  }

  return (
    <Modal
      title={`${inPlace ? 'Run' : 'Install'} ${preview.name} ${preview.version}?`}
      onClose={cancel}
      footer={
        <>
          <span className="spacer" />
          <button disabled={busy} onClick={cancel}>
            Cancel
          </button>
          <button className="primary" disabled={busy} onClick={install}>
            {inPlace ? (busy ? 'Starting…' : 'Agree and run') : busy ? 'Installing…' : 'Install'}
          </button>
        </>
      }
    >
      <div className={styles.body}>
        <p className={styles.author}>{preview.author ? `by ${preview.author}` : 'No author given'}</p>
        {!inPlace && <p className={styles.source}>{SOURCES[preview.source]}</p>}
        {preview.description && <p className={styles.description}>{preview.description}</p>}
        {inPlace && (
          <p className={styles.update}>
            {installed ? `Its files changed outside BrainSpace since you agreed to version ${installed.version}.` : 'It was copied in from outside BrainSpace.'}
          </p>
        )}
        {installed && !inPlace && (
          <p className={styles.update}>
            Update from {installed.version || 'an earlier version'} to {preview.version}
          </p>
        )}
        {replacesAnother && <p className={styles.update}>{replacementNote(installed)}</p>}
        {!limited && (
          <Alert variant="destructive" className={styles.warning}>
            <TriangleAlertIcon />
            <AlertDescription className={styles.warningText}>{PLUGIN_WARNING}</AlertDescription>
          </Alert>
        )}
        <div>
          <h3 className={styles.heading}>What the plug-in can do</h3>
          <div className={styles.facts}>
            <div>
              <h4 className={styles.factTitle}>Hooks into</h4>
              {preview.extends.length === 0 ? (
                <span className="muted small">Nothing</span>
              ) : (
                <ul className={styles.bullets}>
                  {preview.extends.map((point) => (
                    <li key={point}>{EXTENSION_POINTS[point] ?? point}</li>
                  ))}
                </ul>
              )}
            </div>
            <PluginPermissions api={preview.api} permissions={preview.permissions} hasUi={preview.hasUi} hasBackend={preview.hasBackend} />
          </div>
          {installed && added.length > 0 && (
            <p className={styles.newlyDeclared}>New in this version: {added.join('; ')}</p>
          )}
        </div>
      </div>
    </Modal>
  )
}
