import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { assert, mockHost, mountWorker, test } from 'orca/testing'
import type { OrcaWorkerApi } from 'orca/worker'
import * as main from '../../resources/plugins/launch/stablyai.orca-rsi-board/src/worker.ts'
import type { BoardSnapshotMessage } from '../../resources/plugins/launch/stablyai.orca-rsi-board/src/protocol.ts'

function asSnapshot(v: unknown): BoardSnapshotMessage {
  assert.ok(v && typeof v === 'object' && 'ok' in v)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: worker board.get/refresh returns BoardSnapshotMessage verified for ok key above.
  return v as BoardSnapshotMessage
}

function asQueueRes(v: unknown): { ok: boolean; sshTarget: string | null; error: string | null } {
  assert.ok(v && typeof v === 'object' && 'ok' in v && 'sshTarget' in v)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: worker npu.queue.get returns BoardNpuQueueSnapshot checked for ok/sshTarget above.
  return v as { ok: boolean; sshTarget: string | null; error: string | null }
}

function asJumpRes(v: unknown): { ok: boolean; error?: string; data?: { opened?: boolean } } {
  assert.ok(v && typeof v === 'object' && 'ok' in v)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: worker board.openGroupMessage returns {ok,error?,data?} checked for ok above.
  return v as { ok: boolean; error?: string; data?: { opened?: boolean } }
}

test('loads generic metric slots from board snapshot and broadcasts on refresh', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'serving-board-worker-'))
  const boardFile = join(dir, 'demo.serving-board.json')
  let worker: {
    request: (name: string, input?: unknown) => Promise<unknown>
    posts: { event: string }[]
    refusals: unknown[]
    deactivate: () => Promise<void>
  } | null = null
  try {
    await writeFile(
      boardFile,
      JSON.stringify({
        schemaVersion: 1,
        project: 'Generic Pilot',
        revision: 3,
        mainline: {
          version: 'V1',
          primaryMetric: {
            name: 'Throughput',
            unit: 'tok/s',
            direction: 'higher_is_better',
            value: 1420,
            baseline: 1000,
            target: 1600
          }
        },
        activeJob: { state: 'idle', jobId: null }
      }),
      'utf8'
    )

    const host = mockHost({
      settings: { boardPath: boardFile },
      results: { 'statusBar.update': { ok: true } }
    })
    worker = await mountWorker(main, { host })

    const snap = asSnapshot(await worker.request('board.get'))
    assert.equal(snap.ok, true)
    assert.equal(snap.board?.revision, 3)
    assert.equal(snap.board?.mainline?.primaryMetric?.name, 'Throughput')
    assert.equal(snap.board?.mainline?.primaryMetric?.unit, 'tok/s')

    const statusCalls = host.callsOf('statusBar.update')
    assert.ok(statusCalls.length >= 1)
    const firstCall = statusCalls[0]
    assert.ok(firstCall && typeof firstCall === 'object' && 'text' in firstCall)
    assert.match(
      String(Reflect.get(firstCall, 'text') ?? ''),
      /Throughput 1420 tok\/s \(\+42\.0%\)/
    )

    const refreshed = asSnapshot(await worker.request('board.refresh'))
    assert.equal(refreshed.ok, true)
    assert.equal(worker.posts.length, 1)
    assert.equal(worker.posts[0].event, 'board.updated')
    assert.deepEqual(worker.refusals, [])
  } finally {
    if (worker) {
      await worker.deactivate()
    }
    await rm(dir, { recursive: true, force: true })
  }
})

test('handles empty metric slots cleanly without hardcoded task defaults and ships empty default boardPath', () => {
  assert.equal(main.DEFAULT_BOARD_PATH, '')
  assert.equal(main.formatMetricBrief(null), '指标待填')
  assert.equal(main.formatMetricBrief({ name: 'P99 Latency', value: null }), 'P99 Latency --')
})

test('isolates concurrent npu.queue.get queries across distinct SSH servers', async () => {
  const host = mockHost({
    settings: { boardPath: '', npuSshTarget: '' },
    results: { 'statusBar.update': { ok: true } }
  })
  const worker = await mountWorker(main, { host })
  try {
    const [rawA, rawB] = await Promise.all([
      worker.request('npu.queue.get', { sshTarget: 'server-a invalid' }),
      worker.request('npu.queue.get', { sshTarget: 'server-b invalid' })
    ])
    const resA = asQueueRes(rawA)
    const resB = asQueueRes(rawB)

    assert.equal(resA.ok, false)
    assert.equal(resB.ok, false)
    assert.equal(resA.sshTarget, 'server-a invalid')
    assert.equal(resB.sshTarget, 'server-b invalid')
    assert.notEqual(resA.sshTarget, resB.sshTarget)
  } finally {
    await worker.deactivate()
  }
})

test('degrades gracefully on stock Orca and forwards botGroups.openMessage on Fork host', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'serving-board-jump-'))
  const boardFile = join(dir, 'demo.serving-board.json')
  let stockWorker: {
    request: (name: string, input?: unknown) => Promise<unknown>
    deactivate: () => Promise<void>
  } | null = null
  try {
    await writeFile(boardFile, JSON.stringify({ project: 'Jump Test', revision: 1 }), 'utf8')

    const stockHost = mockHost({
      settings: { boardPath: boardFile },
      results: { 'statusBar.update': { ok: true } }
    })
    stockWorker = await mountWorker(main, { host: stockHost })
    const stockSnap = asSnapshot(await stockWorker.request('board.get'))
    assert.equal(stockSnap.capabilities?.canOpenGroupMessage, false)
    const stockJump = asJumpRes(
      await stockWorker.request('board.openGroupMessage', { groupId: 'grp-1', messageId: 'msg-1' })
    )
    assert.equal(stockJump.ok, false)
    assert.match(stockJump.error ?? '', /botGroups\.openMessage/)
    await stockWorker.deactivate()
    stockWorker = null

    const handlers = new Map<string, (input?: unknown) => Promise<unknown>>()
    const forwarded: { method: string; params: unknown }[] = []
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal Fork OrcaWorkerApi stub providing every host/settings/panels/commands method invoked by main.default().
    const forkOrca = {
      host: {
        has: (method: string) =>
          method === 'botGroups.openMessage' || method === 'botGroups.readMessages',
        call: async (method: string, params: unknown) => {
          forwarded.push({ method, params })
          return { opened: true, method, params }
        }
      },
      settings: {
        get: async () => boardFile,
        set: async () => {},
        onDidChange: () => () => {}
      },
      panels: {
        handle: (name: string, fn: (input?: unknown) => Promise<unknown>) => {
          handlers.set(name, fn)
        },
        post: () => {}
      },
      commands: {
        register: () => {}
      },
      log: () => {}
    } as unknown as OrcaWorkerApi

    await main.default(forkOrca)
    try {
      const snap = asSnapshot(await handlers.get('board.get')?.())
      assert.equal(snap.capabilities?.canOpenGroupMessage, true)
      assert.equal(snap.capabilities?.canReadGroupMessages, true)
      const jumpRes = asJumpRes(
        await handlers.get('board.openGroupMessage')?.({ groupId: 'grp-1', messageId: 'msg-42' })
      )
      assert.equal(jumpRes.ok, true)
      assert.equal(jumpRes.data?.opened, true)
      assert.equal(forwarded.length, 1)
      assert.equal(forwarded[0].method, 'botGroups.openMessage')
    } finally {
      main.deactivate()
    }
  } finally {
    if (stockWorker) {
      await stockWorker.deactivate()
    }
    await rm(dir, { recursive: true, force: true })
  }
})
