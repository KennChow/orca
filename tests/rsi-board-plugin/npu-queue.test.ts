import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  fetchNpuQueueSnapshot,
  parseQrunDevicesJson,
  parseQrunListOutput,
  resolveNpuServer
} from '../../resources/plugins/launch/stablyai.orca-rsi-board/src/npu-queue.ts'

const SAMPLE_DEVICES_JSON = JSON.stringify({
  cards: [
    { id: 0, runtime_id: 0, state: 'busy' },
    { id: 1, runtime_id: 1, state: 'available' },
    { id: 2, runtime_id: 2, state: 'available' },
    { id: 3, runtime_id: 3, state: 'available' }
  ]
})

const SAMPLE_LIST = [
  'qrun-next | 所有用户',
  '共 2110 项  活动 1  排队 1  已结束 2108',
  '┌──────────────────┬───────────┬─────────────┬───────────┬──────────┬─────────────┬────────────────────────────┐',
  '│ 任务 ID          │ 用户      │ 状态/退出码 │ 卡号/申请 │ 耗时     │ 提交时间    │ 任务名称                   │',
  '├──────────────────┼───────────┼─────────────┼───────────┼──────────┼─────────────┼────────────────────────────┤',
  '│ be2e0b5c27994d87 │ p00979900 │ 运行中      │ 0         │ 1m58s    │ 12-27 00:27 │ k31-16p8d-y125-d0-r2       │',
  '│ a1b2c3d4e5f60708 │ z00841254 │ 排队中      │ 申请:1    │ 0m12s    │ 12-27 00:29 │ p001-batched-16400         │',
  '│ 1bbb7b47b5214add │ z00841254 │ 已完成(0)   │ 历史:0    │ 3m51s    │ 12-26 21:07 │ retest-p-005-e-010         │',
  '└──────────────────┴───────────┴─────────────┴───────────┴──────────┴─────────────┴────────────────────────────┘'
].join('\n')

test('parseQrunDevicesJson and parseQrunListOutput parse live qrun-next tables accurately', () => {
  const cards = parseQrunDevicesJson(SAMPLE_DEVICES_JSON)
  assert.equal(cards.length, 4)
  assert.equal(cards[0].state, 'busy')
  assert.equal(cards[1].state, 'available')

  const parsed = parseQrunListOutput(SAMPLE_LIST, 'z00841254')
  assert.equal(parsed.totalCount, 2110)
  assert.equal(parsed.activeCount, 1)
  assert.equal(parsed.queuedCount, 1)
  assert.equal(parsed.blockedCount, 0)
  assert.equal(parsed.activeJobs.length, 2)
  assert.equal(parsed.activeJobs[0].status, 'running')
  assert.equal(parsed.activeJobs[0].isOwnUser, false)
  assert.equal(parsed.activeJobs[1].status, 'queued')
  assert.equal(parsed.activeJobs[1].isOwnUser, true)
  assert.equal(parsed.recentJobs.length, 1)
  assert.equal(parsed.recentJobs[0].status, 'finished')
})

test('fetchNpuQueueSnapshot merges card slots with running jobs and handles SSH disconnect cleanly', async () => {
  const snap = await fetchNpuQueueSnapshot(
    {
      configured: true,
      sshTarget: 'a5-282',
      sshUser: 'z00841254',
      queueTool: 'qrun-next',
      targetSource: 'board'
    },
    async (args) => {
      assert.ok(args.includes('BatchMode=yes'))
      assert.ok(args.includes('a5-282'))
      return { stdout: `${SAMPLE_DEVICES_JSON}\n__QRUN_SPLIT__\n${SAMPLE_LIST}`, stderr: '' }
    }
  )
  assert.equal(snap.ok, true)
  assert.equal(snap.cards[0].user, 'p00979900')
  assert.equal(snap.cards[0].jobId, 'be2e0b5c27994d87')
  assert.equal(snap.cards[1].state, 'available')

  const offline = await fetchNpuQueueSnapshot(
    {
      configured: true,
      sshTarget: 'a5-282',
      sshUser: 'z00841254',
      queueTool: 'qrun-next',
      targetSource: 'board'
    },
    async () => {
      throw new Error('Control socket connect(/Users/test/.ssh/ctrl): No such file or directory')
    }
  )
  assert.equal(offline.ok, false)
  assert.equal(offline.configured, true)
  assert.equal(offline.recoveryCommand, 'ssh -MNf a5-282')
  assert.match(offline.error || '', /SSH 未连接/)

  // Unrecognized command output must NOT pretend queue is ok & idle
  const garbage = await fetchNpuQueueSnapshot(
    {
      configured: true,
      sshTarget: 'a5-282',
      sshUser: 'z00841254',
      queueTool: 'qrun-next',
      targetSource: 'board'
    },
    async () => ({
      stdout: '\n__QRUN_SPLIT__\nMOTD welcome banner without queue table\n',
      stderr: ''
    })
  )
  assert.equal(garbage.ok, false)
  assert.match(garbage.error || '', /无法识别/)

  // Single blocked job must NOT double-count as activeCount=1
  const blockedOnly = parseQrunListOutput(
    '│ deadbeef12345678 │ z00841254 │ blocked │ 0 │ 10m │ 12-27 01:00 │ stuck-job │',
    'z00841254'
  )
  assert.equal(blockedOnly.recognized, true)
  assert.equal(blockedOnly.blockedCount, 1)
  assert.equal(blockedOnly.activeCount, 0)
})

test('resolveNpuServer prefers explicit settingsTarget over query/board target and auto-discovers env.yaml', async () => {
  const root = mkdtempSync(join(tmpdir(), 'npu-queue-env-'))
  try {
    mkdirSync(join(root, 'envs', 'a5-vllm-ascend'), { recursive: true })
    mkdirSync(join(root, 'experiments', 'exp1', 'ledger'), { recursive: true })
    writeFileSync(
      join(root, 'envs', 'a5-vllm-ascend', 'env.yaml'),
      'name: a5-vllm-ascend\nssh:\n  target: a5-282\n  user: z00841254\nqueue:\n  tool: qrun-next\n'
    )
    const boardPath = join(root, 'experiments', 'exp1', 'ledger', 'board.serving-board.json')
    const resolved = await resolveNpuServer({
      board: { scenario: { experimentCard: { env: 'a5-vllm-ascend' } } },
      boardPath
    })
    assert.equal(resolved.configured, true)
    assert.equal(resolved.sshTarget, 'a5-282')
    assert.equal(resolved.targetSource, 'env_yaml')
    assert.equal(resolved.sshUser, 'z00841254')
    assert.equal(resolved.queueTool, 'qrun-next')

    // Explicit plugin setting override wins over board/query target
    const overridden = await resolveNpuServer({
      board: { scenario: { envServer: { sshTarget: 'server-b' } } },
      query: { sshTarget: 'server-b' },
      settingsTarget: 'server-a'
    })
    assert.equal(overridden.sshTarget, 'server-a')
    assert.equal(overridden.targetSource, 'settings')

    // Editor document query (fromEditor=true) must NEVER leak sidebar's board server
    const isolatedEditor = await resolveNpuServer({
      board: { scenario: { envServer: { sshTarget: 'server-sidebar-a', sshUser: 'alice' } } },
      boardPath,
      query: { fromEditor: true, envName: 'env-not-found' }
    })
    assert.equal(isolatedEditor.configured, false)
    assert.equal(isolatedEditor.sshTarget, null)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('fetchNpuQueueSnapshot rejects busy cards with unrecognized list and flags incomplete summary rows', async () => {
  // Busy device cards + garbage list output must report ok=false & listIncomplete=true (never idle!)
  const busyUnrecognized = await fetchNpuQueueSnapshot(
    {
      configured: true,
      sshTarget: 'a5-282',
      sshUser: 'z00841254',
      queueTool: 'qrun-next',
      targetSource: 'board'
    },
    async () => ({
      stdout: `${SAMPLE_DEVICES_JSON}\n__QRUN_SPLIT__\nUnexpected error banner\n`,
      stderr: ''
    })
  )
  assert.equal(busyUnrecognized.ok, false)
  assert.equal(busyUnrecognized.listRecognized, false)
  assert.equal(busyUnrecognized.listIncomplete, true)
  assert.equal(busyUnrecognized.cards.length, 4)
  assert.match(busyUnrecognized.error || '', /占用\/阻塞 1 张/)

  // Valid summary stating active=1 but missing table rows must set listIncomplete=true
  const truncatedSummary = await fetchNpuQueueSnapshot(
    {
      configured: true,
      sshTarget: 'a5-282',
      sshUser: 'z00841254',
      queueTool: 'qrun-next',
      targetSource: 'board'
    },
    async () => ({
      stdout: `${SAMPLE_DEVICES_JSON}\n__QRUN_SPLIT__\nqrun-next | 所有用户\n共 50 项  活动 1  排队 0  已结束 49\n`,
      stderr: ''
    })
  )
  assert.equal(truncatedSummary.ok, true)
  assert.equal(truncatedSummary.listRecognized, true)
  assert.equal(truncatedSummary.listIncomplete, true)
  assert.equal(truncatedSummary.activeCount, 1)
  assert.equal(truncatedSummary.activeJobs.length, 0)

  // stopping job stays in activeJobs & activeCount (never dropped into recentJobs!)
  const stoppingSnap = await fetchNpuQueueSnapshot(
    {
      configured: true,
      sshTarget: 'a5-282',
      sshUser: 'z00841254',
      queueTool: 'qrun-next',
      targetSource: 'board'
    },
    async () => ({
      stdout: `\n__QRUN_SPLIT__\n│ aa11223344556677 │ z00841254 │ stopping │ 0 │ 2m │ 12-27 02:00 │ stopping-job │\n`,
      stderr: ''
    })
  )
  assert.equal(stoppingSnap.ok, true)
  assert.equal(stoppingSnap.activeCount, 1)
  assert.equal(stoppingSnap.activeJobs.length, 1)
  assert.equal(stoppingSnap.activeJobs[0].status, 'stopping')
  assert.equal(stoppingSnap.recentJobs.length, 0)

  // Header-only output without explicit empty summary must set listIncomplete=true
  const headerOnly = await fetchNpuQueueSnapshot(
    {
      configured: true,
      sshTarget: 'a5-282',
      sshUser: 'z00841254',
      queueTool: 'qrun-next',
      targetSource: 'board'
    },
    async () => ({
      stdout: `\n__QRUN_SPLIT__\n│ 任务 ID │ 用户 │ 状态/退出码 │ 卡号/申请 │ 耗时 │ 提交时间 │ 任务名称 │\n`,
      stderr: ''
    })
  )
  assert.equal(headerOnly.ok, true)
  assert.equal(headerOnly.listIncomplete, true)

  // Summary declaring 2 active jobs with only 1 table row must set listIncomplete=true & expectedActiveCount=2
  const partialRows = await fetchNpuQueueSnapshot(
    {
      configured: true,
      sshTarget: 'a5-282',
      sshUser: 'z00841254',
      queueTool: 'qrun-next',
      targetSource: 'board'
    },
    async () => ({
      stdout: `${SAMPLE_DEVICES_JSON}\n__QRUN_SPLIT__\nqrun-next | 所有用户\n共 10 项  活动 2  排队 0  已结束 8\n│ be2e0b5c27994d87 │ p00979900 │ 运行中 │ 0 │ 1m │ 12-27 00:27 │ job-1 │\n`,
      stderr: ''
    })
  )
  assert.equal(partialRows.listIncomplete, true)
  assert.equal(partialRows.expectedActiveCount, 2)
  assert.equal(partialRows.activeJobs.length, 1)
})
