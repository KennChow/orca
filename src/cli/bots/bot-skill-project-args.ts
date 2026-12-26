import { resolve } from 'node:path'
import { normalizeRuntimePathForComparison } from '#shared/file-access/cross-platform-path'
import type { RuntimeRepoList } from '#shared/worktree/catalog/runtime-worktree-contracts'
import type { RuntimeClient } from '../runtime/client'
import { RuntimeClientError } from '../runtime/connection/types'

/** Resolves repo selectors (id, local path, or displayName) against the host's registered repos. */
export async function resolveSkillProjectRepoIds(
  client: RuntimeClient,
  selectors: readonly string[],
  cwd: string
): Promise<string[]> {
  if (selectors.length === 0) {
    return []
  }
  const { repos } = (await client.call<RuntimeRepoList>('repo.list')).result
  const resolved: string[] = []
  const seen = new Set<string>()
  for (const raw of selectors) {
    const selector = raw.trim()
    if (!selector) {
      throw new RuntimeClientError('invalid_argument', 'Skill project selector cannot be empty.')
    }
    const byId = repos.find((repo) => repo.id === selector)
    let matched = byId
    if (!matched) {
      const targetPath = normalizeRuntimePathForComparison(resolve(cwd, selector))
      matched = repos.find(
        (repo) => !repo.connectionId && normalizeRuntimePathForComparison(repo.path) === targetPath
      )
    }
    if (!matched) {
      const lower = selector.toLowerCase()
      const byName = repos.filter((repo) => repo.displayName.toLowerCase() === lower)
      if (byName.length === 1) {
        matched = byName[0]
      } else if (byName.length > 1) {
        throw new RuntimeClientError(
          'invalid_argument',
          `Multiple repos match "${selector}". Pass the repo id or path instead.`
        )
      }
    }
    if (!matched) {
      throw new RuntimeClientError(
        'invalid_argument',
        `No registered repo matches "${selector}". Register it first with \`orca repo add <path>\` or pass a repo id from \`orca repo list\`.`
      )
    }
    if (!seen.has(matched.id)) {
      seen.add(matched.id)
      resolved.push(matched.id)
    }
  }
  return resolved
}
