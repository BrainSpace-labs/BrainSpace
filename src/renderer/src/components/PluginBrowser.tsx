import { useCallback, useEffect, useState } from 'react'
import { DownloadIcon, ExternalLinkIcon, SearchIcon, TriangleAlertIcon } from 'lucide-react'
import type { RegistryPlugin } from '../../../shared/pluginRegistry'
import { permissionLabel, type InstallPreview, type PluginInfo } from '../../../shared/plugins'
import { isNewer, parseVersion } from '../../../shared/version'
import styles from '../css/PluginBrowser.module.css'
import { useRun } from '../hooks'
import { errorMessage, type Notify } from '../util'
import { formatSize } from './DeckFileDialogs'
import { Alert, AlertDescription } from './shadcn/alert'
import { Badge } from './shadcn/badge'
import { Button } from './shadcn/button'
import { Input } from './shadcn/input'
import { Spinner } from './shadcn/spinner'

function matches(plugin: RegistryPlugin, query: string): boolean {
  const text = [plugin.name, plugin.author, plugin.description, ...plugin.tags].join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).every((word) => text.includes(word))
}

export function PluginBrowser({ installed, notify, onStaged }: { installed: readonly PluginInfo[]; notify: Notify; onStaged: (preview: InstallPreview) => void }) {
  const run = useRun(notify)
  const [plugins, setPlugins] = useState<RegistryPlugin[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [downloading, setDownloading] = useState<string | null>(null)

  const load = useCallback(() => {
    window.api
      .pluginRegistry()
      .then(setPlugins)
      .catch((e) => setError(errorMessage(e)))
  }, [])
  useEffect(load, [load])

  const retry = (): void => {
    setError(null)
    load()
  }
  const download = (id: string): void => {
    setDownloading(id)
    void run(async () => onStaged(await window.api.pluginStageFromRegistry(id))).finally(() => setDownloading(null))
  }

  if (error) {
    return (
      <Alert variant="destructive" className={styles.error}>
        <TriangleAlertIcon />
        <AlertDescription className={styles.errorText}>
          <p>{error}</p>
          <Button size="sm" variant="outline" onClick={retry}>
            Retry
          </Button>
        </AlertDescription>
      </Alert>
    )
  }
  if (!plugins) {
    return (
      <p className={`muted ${styles.message}`}>
        <Spinner /> Loading plug-ins…
      </p>
    )
  }
  if (plugins.length === 0) return <p className={`muted ${styles.message}`}>There are no plug-ins in the registry yet.</p>

  const found = plugins.filter((plugin) => matches(plugin, query.trim()))
  return (
    <div className={styles.root}>
      <div className={styles.search}>
        <SearchIcon />
        <Input type="search" aria-label="Search plug-ins" placeholder="Search plug-ins" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {found.length === 0 && <p className={`muted ${styles.message}`}>No plug-in matches your search.</p>}
      {found.map((plugin) => (
        <RegistryRow
          key={plugin.id}
          plugin={plugin}
          installed={installed.find(({ id }) => id === plugin.id) ?? null}
          downloading={downloading === plugin.id}
          disabled={downloading !== null}
          onDownload={() => download(plugin.id)}
        />
      ))}
    </div>
  )
}

function RegistryRow({ plugin, installed, downloading, disabled, onDownload }: { plugin: RegistryPlugin; installed: PluginInfo | null; downloading: boolean; disabled: boolean; onDownload: () => void }) {
  const newer = installed !== null && isNewer(plugin.version, installed.version)
  const offered = installed === null || newer || !parseVersion(installed.version)
  const replaces = installed !== null && !installed.fromRegistry
  const update = newer && !replaces
  const action = replaces ? 'Replace' : update ? 'Update' : 'Install'
  return (
    <section className={`panel ${styles.plugin}`} aria-label={plugin.name}>
      <div className={styles.head}>
        <div className={styles.title}>
          <h2 className={styles.name}>
            {plugin.name}{' '}
            <span className={styles.version}>
              {plugin.version} · {formatSize(plugin.size)}
            </span>
          </h2>
          {plugin.author && <span className={styles.author}>by {plugin.author}</span>}
        </div>
        <div className={styles.actions}>
          {plugin.deprecated && <Badge variant="outline">No longer maintained</Badge>}
          {!offered && <Badge variant="secondary">Installed</Badge>}
          {offered && !plugin.unavailable && (
            <Button size="sm" variant={update ? 'default' : 'outline'} disabled={disabled} aria-label={`${action} ${plugin.name}`} onClick={onDownload}>
              {downloading ? <Spinner /> : <DownloadIcon />}
              {downloading ? 'Downloading…' : action}
            </Button>
          )}
        </div>
      </div>
      {plugin.description && <p className={styles.description}>{plugin.description}</p>}
      {update && <p className="muted small">Version {installed.version} is installed.</p>}
      {offered && replaces && <p className="muted small">You have {installed.name} {installed.version} with the same id, which did not come from the registry. This replaces it.</p>}
      {offered && plugin.unavailable && <p className={styles.unavailable}>{plugin.unavailable}</p>}
      {plugin.permissions.length > 0 && (
        <ul className={`muted small ${styles.permissions}`} aria-label="What it says it does">
          {plugin.permissions.map((permission) => (
            <li key={permission}>{permissionLabel(permission)}</li>
          ))}
        </ul>
      )}
      <Button className={styles.source} variant="link" size="sm" onClick={() => void window.api.openExternal(plugin.repository).catch(() => {})}>
        <ExternalLinkIcon /> Source code
      </Button>
    </section>
  )
}
