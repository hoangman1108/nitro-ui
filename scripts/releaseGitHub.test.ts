import { expect, test } from 'bun:test'
import { formatReleaseCommits } from './releaseGitHub'

test('release notes omit selected pull requests across areas and sections', () => {
  const commits = [
    ['abc0001', 'feat(renderer): add a component (#101)', ''],
    ['abc0002', 'feat(runtime): add a runtime feature (#102)', ''],
    ['abc0003', 'fix(bundler): fix bundle generation (#103)', ''],
    ['abc0004', 'fix(bundler): preserve source maps (#104)', ''],
  ]
  const records = commits.map((record) => record.join('\0'))
  const history = records.join('\x1e')
  const omittedPullRequests = new Set([102, 103])
  const notes = formatReleaseCommits(history, omittedPullRequests)
  expect(notes).toEqual([
    '## Features',
    '- **Renderer**',
    '  - add a component ([#101](https://github.com/margelo/nitro-ui/pull/101))',
    '## Fixes',
    '- **Bundler**',
    '  - preserve source maps ([#104](https://github.com/margelo/nitro-ui/pull/104))',
  ])
})
