import { appTooOld, isExtensionPoint, isKnownPermission, MAX_PLUGIN_BYTES, permissionProblem, PLUGIN_API, PLUGIN_ID, type ExtensionPoint, type Permission } from './plugins'
import { compareVersions, isNewer, parseVersion } from './version'

export const REGISTRY_SCHEMA = 2

export interface RegistryPlugin {
  id: string
  name: string
  version: string
  author: string
  description: string
  tags: string[]
  extends: ExtensionPoint[]
  permissions: Permission[]
  repository: string
  size: number
  deprecated: boolean
  unavailable: string | null
}

export interface RegistryRelease {
  plugin: RegistryPlugin
  downloadUrl: string
  sha256: string
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter(isText) : [])

interface Release {
  version: string
  extends: ExtensionPoint[]
  permissions: Permission[]
  size: number
  downloadUrl: string
  sha256: string
  unavailable: string | null
}

function isReleaseAsset(downloadUrl: string, repository: string): boolean {
  return URL.canParse(downloadUrl) && new URL(downloadUrl).href.startsWith(`${repository}/releases/download/`)
}

function unavailableReason(release: Record<string, unknown>, api: number, appVersion: string): string | null {
  const minAppVersion = isText(release.minAppVersion) ? release.minAppVersion : undefined
  if (appTooOld(minAppVersion, appVersion)) return `Needs BrainSpace ${minAppVersion} or newer. This is ${appVersion}.`
  if (api > PLUGIN_API) return 'Needs a newer version of BrainSpace.'
  if ((release.size as number) > MAX_PLUGIN_BYTES) return 'It is too large to install.'
  const point = texts(release.extends).find((value) => !isExtensionPoint(value))
  if (point) return `Needs a newer version of BrainSpace. This one does not know the extension point “${point}”.`
  const permissions = texts(release.permissions)
  const unknown = permissions.find((value) => !isKnownPermission(value))
  if (unknown) return `Needs a newer version of BrainSpace. This one does not know the permission “${unknown}”.`
  const problem = permissions.map((value) => permissionProblem(value, api)).find((value) => value !== null)
  if (problem) return `BrainSpace cannot install it: ${problem}.`
  return null
}

function parseRelease(version: string, release: unknown, appVersion: string, repository: string | null): Release | null {
  if (!isObject(release) || !parseVersion(version)) return null
  const { api, size, sha256, downloadUrl } = release
  if (!Number.isSafeInteger(api) || (api as number) < 1 || !Number.isSafeInteger(size) || (size as number) <= 0) return null
  if (!isText(downloadUrl) || !isText(sha256) || !/^[a-f0-9]{64}$/.test(sha256)) return null
  if (repository !== null && !isReleaseAsset(downloadUrl, repository)) return null
  return {
    version,
    extends: texts(release.extends).filter(isExtensionPoint),
    permissions: texts(release.permissions).filter(isKnownPermission),
    size: size as number,
    downloadUrl,
    sha256,
    unavailable: unavailableReason(release, api as number, appVersion)
  }
}

function newestCompatible(versions: Record<string, unknown>, latest: Release, appVersion: string, repository: string | null): Release {
  const older = Object.entries(versions)
    .map(([version, release]) => parseRelease(version, release, appVersion, repository))
    .filter((release) => release !== null)
    .filter((release) => !release.unavailable && !parseVersion(release.version)!.prerelease && isNewer(latest.version, release.version))
    .sort((a, b) => compareVersions(parseVersion(b.version)!, parseVersion(a.version)!))
  return older[0] ?? latest
}

function parseEntry(entry: unknown, appVersion: string, anyDownload: boolean): RegistryRelease | null {
  if (!isObject(entry) || !isObject(entry.versions) || !isText(entry.latest)) return null
  const { id, name, repository } = entry
  if (!isText(id) || !PLUGIN_ID.test(id) || !isText(name)) return null
  if (!isText(repository) || !repository.startsWith('https://github.com/')) return null
  const downloadsFrom = anyDownload ? null : repository
  const latest = parseRelease(entry.latest, entry.versions[entry.latest], appVersion, downloadsFrom)
  if (!latest) return null
  const { downloadUrl, sha256, ...release } = latest.unavailable ? newestCompatible(entry.versions, latest, appVersion, downloadsFrom) : latest
  return {
    plugin: {
      id,
      name,
      author: isText(entry.author) ? entry.author : '',
      description: isText(entry.description) ? entry.description : '',
      tags: texts(entry.tags),
      repository,
      deprecated: entry.deprecated === true,
      ...release
    },
    downloadUrl,
    sha256
  }
}

export function parseRegistry(json: unknown, appVersion: string, anyDownload = false): RegistryRelease[] {
  if (!isObject(json) || !Array.isArray(json.plugins)) throw new Error('The plug-in registry cannot be read')
  if (json.schemaVersion !== REGISTRY_SCHEMA) throw new Error('The plug-in registry has a format this version of BrainSpace does not know. Update BrainSpace to browse plug-ins.')
  return json.plugins
    .map((entry) => parseEntry(entry, appVersion, anyDownload))
    .filter((release) => release !== null)
    .sort((a, b) => a.plugin.name.localeCompare(b.plugin.name))
}
