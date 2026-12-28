// The only network traffic: the list of releases of each app, and the files you install.

import { createHash } from 'node:crypto'
import * as fs from 'node:fs'

export type Asset = { name: string; browser_download_url: string; size: number; digest?: string | null }
export type Release = { tag_name: string; html_url: string; draft?: boolean; prerelease?: boolean; assets: Asset[]; body?: string | null; published_at?: string | null }

export const versionOf = (r: Release) => r.tag_name.replace(/^v/, '')

/** a > b for x.y.z versions. */
export function newer(a: string, b: string): boolean {
  const parts = (v: string) => v.replace(/^v/, '').split(/[.+-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0)
  const [x, y] = [parts(a), parts(b)]
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0)
  return false
}

/** An app's published releases, newest version first; none when the repository is private or has none. */
export async function releases(api: string, repo: string, agent: string): Promise<Release[]> {
  const r = await fetch(`${api}/repos/${repo}/releases?per_page=30`, { headers: { accept: 'application/vnd.github+json', 'user-agent': agent }, signal: AbortSignal.timeout(30_000) })
  if (r.status === 404) return []
  if (r.status === 403 || r.status === 429) throw new Error('GitHub allows no more requests from this network for now; try again in an hour')
  if (!r.ok) throw new Error(`GitHub answered ${r.status}`)
  const list = ((await r.json()) as Release[]).filter((x) => !x.draft && !x.prerelease)
  return list.sort((a, b) => (newer(a.tag_name, b.tag_name) ? -1 : newer(b.tag_name, a.tag_name) ? 1 : 0))
}

/** Downloads a release's file and checks it against the SHA-256 GitHub publishes. Throws, with nothing left behind, when it does not match. */
export async function download(asset: Asset, file: string, agent: string, progress: (percent: number) => void): Promise<void> {
  const expected = /^sha256:([0-9a-f]{64})$/.exec(asset.digest ?? '')?.[1]
  if (!expected) throw new Error(`${asset.name} has no checksum on GitHub`)
  const r = await fetch(asset.browser_download_url, { headers: { 'user-agent': agent } })
  if (!r.ok || !r.body) throw new Error(`GitHub answered ${r.status}`)
  const hash = createHash('sha256')
  const out = await fs.promises.open(file, 'w')
  try {
    let got = 0
    let shown = 0
    for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
      hash.update(chunk)
      got += chunk.length
      await out.writeFile(chunk)
      const percent = Math.floor((got / (asset.size || got)) * 100)
      if (percent >= shown + 2) progress((shown = percent))
    }
    if (hash.digest('hex') !== expected) throw new Error(`${asset.name} does not match its checksum on GitHub`)
    await out.close()
  } catch (e) {
    await out.close().catch(() => {})
    fs.rmSync(file, { force: true })
    throw e
  }
}
