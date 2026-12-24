import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { z } from 'zod'
import { run } from '../packages/nitro-ui-cli/src/run'

const root = resolve(import.meta.dir, '..')
const repository = 'margelo/nitro-ui'
const url = `https://github.com/${repository}`
const sections = ['Breaking changes', 'Features', 'Fixes', 'Performance', 'Other changes'] as const
type Section = typeof sections[number]
const types = new Map<string, Section>([
  ['feat', 'Features'], ['fix', 'Fixes'], ['perf', 'Performance'],
])
// Commits with one of these as their type or area don't change the SDK that apps install, so the notes leave them out.
const omitted = new Set(['chore', 'ci', 'docs', 'release', 'test', 'triage'])
const releaseNotesConfig = z.strictObject({ omitPullRequests: z.array(z.number().int().positive()) })

function git(...args: string[]): string {
  const output = execFileSync('git', args, { cwd: root, encoding: 'utf8' })
  return output.trimEnd()
}

type Area = { lines: string[], subareas: Map<string, string[]> }

function areaTitle(scope: string | undefined): string {
  if (scope === undefined) return 'General'
  if (scope === 'ios') return 'iOS'
  if (scope === 'cli') return 'CLI'
  const firstLetter = scope.charAt(0)
  return firstLetter.toUpperCase() + scope.slice(1)
}

export function formatReleaseCommits(history: string, omittedPullRequests: ReadonlySet<number>): string[] {
  const grouped = new Map<Section, Map<string, Area>>()
  for (const record of history.split('\x1e')) {
    const fields = record.trim()
    const [sha, subject, body] = fields.split('\0')
    if (subject === undefined || sha === undefined || body === undefined) continue
    const header = /^(\w+)(?:\(([^)]+)\))?(!)?: (.+)$/.exec(subject)
    if (header === null) continue
    const [, type, scope, breaking, description] = header
    if (type === undefined || description === undefined) continue
    const pr = / \(#(\d+)\)$/.exec(description)
    if (pr !== null) {
      const number = Number(pr[1])
      if (omittedPullRequests.has(number)) continue
    }
    // A scope like `renderer/list` lists the commit under a List subarea of Renderer.
    const [areaScope, subareaScope] = scope?.split('/', 2) ?? []
    if (omitted.has(type) || (areaScope !== undefined && omitted.has(areaScope))) continue
    const footer = /^BREAKING[ -]CHANGE: ([\s\S]*?)(?=^(?:[\w-]+|BREAKING CHANGE)(?:: | #)|(?![\s\S]))/m.exec(body)
    const detail = footer?.[1]?.trim()
    const section = breaking !== undefined || footer !== null ? 'Breaking changes' : types.get(type) ?? 'Other changes'
    const summary = description.replace(/ \(#\d+\)$/, '')
    const shortSha = sha.slice(0, 7)
    const link = pr === null ? `[${shortSha}](${url}/commit/${sha})` : `[#${pr[1]}](${url}/pull/${pr[1]})`
    const indent = subareaScope === undefined ? '  ' : '    '
    let line = `${indent}- ${summary} (${link})`
    if (detail) {
      const paragraph = detail.replace(/\s+/g, ' ')
      line += `\n${indent}  ${paragraph}`
    }
    const areas = grouped.get(section) ?? new Map<string, Area>()
    const title = areaTitle(areaScope)
    const area = areas.get(title) ?? { lines: [], subareas: new Map<string, string[]>() }
    if (subareaScope === undefined) {
      area.lines.push(line)
    } else {
      const subarea = areaTitle(subareaScope)
      const lines = area.subareas.get(subarea) ?? []
      lines.push(line)
      area.subareas.set(subarea, lines)
    }
    areas.set(title, area)
    grouped.set(section, areas)
  }
  const parts: string[] = []
  for (const section of sections) {
    const areas = grouped.get(section)
    if (areas === undefined) continue
    parts.push(`## ${section}`)
    const sortedAreas = [...areas].sort(([left], [right]) => left.localeCompare(right))
    for (const [title, area] of sortedAreas) {
      parts.push(`- **${title}**`, ...area.lines)
      const sortedSubareas = [...area.subareas].sort(([left], [right]) => left.localeCompare(right))
      for (const [subarea, lines] of sortedSubareas) {
        parts.push(`  - **${subarea}**`, ...lines)
      }
    }
  }
  return parts
}

export async function releaseNotes(version: string) {
  const tag = `v${version}`
  const prerelease = version.includes('-')
  const commit = git('rev-parse', 'HEAD')
  const previous = git('describe', '--tags', '--first-parent', '--abbrev=0', '--match', 'v[0-9]*.[0-9]*.[0-9]*', '--exclude', tag, commit)
  const history = git('log', '--no-merges', '--format=%H%x00%s%x00%b%x1e', `${previous}..${commit}`)
  const directory = join(import.meta.dir, 'release-notes')
  const configPath = join(directory, `${version}.json`)
  const configFile = Bun.file(configPath)
  const hasConfig = await configFile.exists()
  const omittedPullRequests = new Set<number>()
  if (hasConfig) {
    const contents: unknown = await configFile.json()
    const config = releaseNotesConfig.parse(contents)
    for (const number of config.omitPullRequests) omittedPullRequests.add(number)
  }
  const parts = []
  const path = join(directory, `${version}.md`)
  const context = Bun.file(path)
  const exists = await context.exists()
  if (exists) {
    const contents = await context.text()
    parts.push(contents.trim())
  }
  const commitNotes = formatReleaseCommits(history, omittedPullRequests)
  parts.push(...commitNotes)
  if (parts.length > 0) parts.push('')
  parts.push(`[Full changelog](${url}/compare/${previous}...${tag})`)
  const notes = parts.join('\n')
  return { tag: tag, commit: commit, notes: notes, prerelease: prerelease }
}

export async function checkReleaseSource(): Promise<void> {
  const changes = git('status', '--porcelain', '--ignore-submodules=none')
  if (changes !== '') throw new Error('Publish from a clean checkout of the committed release.')
  await run(['git', 'fetch', '--tags', 'origin', 'main:refs/remotes/origin/main'], root)
  const landed = git('branch', '--remotes', '--contains', 'HEAD', '--list', 'origin/main')
  if (landed === '') throw new Error('Land the release commit on origin/main before publishing.')
}

const releaseResponse = z.object({
  data: z.object({ repository: z.object({ release: z.object({ isDraft: z.boolean(), isPrerelease: z.boolean() }).nullable() }) }),
})

export function checkGitHubRelease(tag: string, commit: string, prerelease: boolean): boolean {
  const localTag = git('tag', '--list', tag)
  if (localTag !== '') {
    const taggedCommit = git('rev-parse', `refs/tags/${tag}^{commit}`)
    if (taggedCommit !== commit) throw new Error(`${tag} already points to ${taggedCommit}. Check out that commit to resume.`)
  }
  const query = 'query($tag: String!) { repository(owner: "margelo", name: "nitro-ui") { release(tagName: $tag) { isDraft isPrerelease } } }'
  const output = execFileSync('gh', ['api', 'graphql', '-f', `query=${query}`, '-f', `tag=${tag}`], { cwd: root, encoding: 'utf8' })
  const json: unknown = JSON.parse(output)
  const result = releaseResponse.parse(json)
  const release = result.data.repository.release
  if (release === null) return false
  if (localTag === '' || release.isDraft || release.isPrerelease !== prerelease) throw new Error(`Check the existing GitHub release for ${tag} before publishing.`)
  return true
}

export async function publishGitHubRelease(tag: string, commit: string, notes: string, prerelease: boolean, outputDirectory: string): Promise<void> {
  const localTag = git('tag', '--list', tag)
  const tagRef = `refs/tags/${tag}`
  const source = localTag === tag ? tagRef : commit
  await run(['git', 'push', 'origin', `${source}:${tagRef}`], root)
  const path = join(outputDirectory, `${tag}.md`)
  await writeFile(path, notes)
  const releaseFlag = prerelease ? '--prerelease' : '--latest'
  await run(['gh', 'release', 'create', tag, '--repo', repository, '--verify-tag', releaseFlag, '--title', tag, '--notes-file', path], root)
}
