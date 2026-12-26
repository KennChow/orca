import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pluginHostVersion } from '#shared/plugins/installation/plugin-host-version'
import { inspectPluginInstallTree } from '../installation/plugin-install-staging'
import { bootstrapBundledPlugins, isBundledPluginKey } from './plugin-bundled-bootstrap'

const LAUNCH_ROOT = resolve(process.cwd(), 'resources/plugins/launch')
const RSI_BOARD_KEY = 'stablyai.orca-rsi-board'

describe('bundled RSI optimization board plugin', () => {
  it('registers stablyai.orca-rsi-board in bundled-plugins.json with valid manifest and matching hash', async () => {
    expect(await isBundledPluginKey(LAUNCH_ROOT, RSI_BOARD_KEY)).toBe(true)

    const hostVersion = pluginHostVersion('1.4.214')
    const inspection = await inspectPluginInstallTree({
      rootDir: join(LAUNCH_ROOT, RSI_BOARD_KEY),
      hostVersion,
      identity: { pluginKey: RSI_BOARD_KEY }
    })
    expect(inspection.ok).toBe(true)
    if (!inspection.ok) {
      return
    }

    expect(inspection.pluginKey).toBe(RSI_BOARD_KEY)
    expect(inspection.manifest.manifestVersion).toBe(2)
    if (inspection.manifest.manifestVersion !== 2) {
      return
    }
    expect(inspection.manifest.execution).toBe('trusted-worker')
    expect(inspection.manifest.capabilities.map((c) => c.kind)).toEqual(
      expect.arrayContaining(['settings:own', 'bot-groups:read'])
    )
    expect(inspection.manifest.contributes.customEditors.map((e) => e.id)).toEqual(
      expect.arrayContaining(['board-editor', 'experiment-card-editor'])
    )
  })

  it('installs cleanly via bootstrapBundledPlugins without errors', async () => {
    const userDataPath = await mkdtemp(join(tmpdir(), 'orca-bundled-rsi-board-'))
    try {
      const hostVersion = pluginHostVersion('1.4.214')
      const first = await bootstrapBundledPlugins({
        root: LAUNCH_ROOT,
        userDataPath,
        hostVersion
      })
      expect(first.errors).toEqual([])
      expect(first.installed).toContain(RSI_BOARD_KEY)

      const second = await bootstrapBundledPlugins({
        root: LAUNCH_ROOT,
        userDataPath,
        hostVersion
      })
      expect(second.errors).toEqual([])
      expect(second.unchanged).toContain(RSI_BOARD_KEY)
    } finally {
      await rm(userDataPath, { recursive: true, force: true })
    }
  })
})
