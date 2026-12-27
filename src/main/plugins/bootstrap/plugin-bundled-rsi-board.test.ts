import { execFile } from 'node:child_process'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { pluginHostVersion } from '#shared/plugins/installation/plugin-host-version'
import { inspectPluginInstallTree } from '../installation/plugin-install-staging'
import { bootstrapBundledPlugins, isBundledPluginKey } from './plugin-bundled-bootstrap'

const LAUNCH_ROOT = resolve(process.cwd(), 'resources/plugins/launch')
const RSI_BOARD_KEY = 'stablyai.orca-rsi-board'
const execFileAsync = promisify(execFile)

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

  it('passes all bundled RSI board plugin unit tests via orca-test-register', async () => {
    const testsDir = resolve(process.cwd(), 'tests/rsi-board-plugin')
    const registerPath = resolve(
      process.cwd(),
      'resources/plugins/declarative/orca-test-register.mjs'
    )
    const testFiles = (await readdir(testsDir))
      .filter((name) => name.endsWith('.test.ts'))
      .sort()
      .map((name) => join(testsDir, name))
    expect(testFiles.length).toBeGreaterThanOrEqual(6)

    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      ['--import', registerPath, '--test', '--test-reporter=tap', ...testFiles],
      { cwd: join(LAUNCH_ROOT, RSI_BOARD_KEY), timeout: 30_000 }
    )
    const tapOutput = `${stdout}\n${stderr}`
    const readTapCount = (label: string): number => {
      const m = tapOutput.match(new RegExp(`^# ${label} (\\d+)$`, 'm'))
      return m ? Number.parseInt(m[1], 10) : -1
    }
    const totalTests = readTapCount('tests')
    const passedTests = readTapCount('pass')
    const failedTests = readTapCount('fail')
    const cancelledTests = readTapCount('cancelled')
    const skippedTests = readTapCount('skipped')
    expect(totalTests).toBeGreaterThanOrEqual(testFiles.length)
    expect(failedTests).toBe(0)
    expect(cancelledTests).toBe(0)
    expect(skippedTests).toBe(0)
    expect(passedTests).toBe(totalTests)
  })
})
