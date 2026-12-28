export type MetricDirection = 'lower_is_better' | 'higher_is_better'

export type BoardGroupRef = {
  groupId: string
  threadId?: string
  messageId?: string
  sequence?: number
}

export type BoardCitation = {
  sourceId: string
  cardId: string
}

export type BoardKnowledgeSource = {
  id: string
  type: string
  version?: string
  ref?: string | null
  path?: string | null
  url?: string | null
  roles?: string[]
  writable?: boolean
  active?: boolean
}

export type BoardKnowledgeStat = {
  sourceId: string
  citations: number
  adoptedCitations: number
  adoptionRate: number
  proposalIds?: string[]
}

export type BoardPackViewSpec = {
  id: string
  type: string
  title: string
  unit?: string
  rowsKey?: string
  colsKey?: string
  valueKey?: string
  data?: unknown
}

export type BoardMetricSlot = {
  key?: string
  name: string
  unit?: string
  direction?: MetricDirection
  value: number | null
  baseline?: number | null
  target?: number | null
}

export type BoardMainlineHistoryEntry = {
  version: string
  track?: string
  parentVersion?: string | null
  proposalId: string | null
  experimentId: string | null
  commitSha: string | null
  configurationSha256: string | null
  primaryValue: number | null
  deltaPct: number | null
  adoptedAt: string
}

export type BoardTrackState = {
  version?: string
  commitSha?: string | null
  configurationSha256?: string | null
  baselineInvalidated?: boolean
  primaryMetric?: BoardMetricSlot | null
  secondaryMetrics?: BoardMetricSlot[]
  history?: BoardMainlineHistoryEntry[]
}

export type BoardTopic = {
  id: string
  track?: string
  title: string
  bottleneck?: string
  lane?: string
  evidence?: string[]
  groupRef?: BoardGroupRef | null
  status: string
  createdAt?: string
}

export type BoardReview = {
  reviewer: string
  verdict: 'approve' | 'concern' | 'reject'
  comment: string
  evidence?: string[]
  citedKnowledge?: BoardCitation[]
  groupRef?: BoardGroupRef | null
  at: string
}

export type BoardDecisionRecord = {
  from: string
  to: string
  actor: string
  rationale: string
  rootCause: string | null
  independentRetestExperimentId?: string | null
  allowRegressionReason?: string | null
  groupRef?: BoardGroupRef | null
  at: string
}

export type BoardProposal = {
  id: string
  topicId?: string | null
  track?: string
  parent?: string | null
  parentMainlineVersion?: string
  adoptedVersion?: string
  title: string
  author: string
  model?: string
  lane?: string
  hypothesis?: string
  expectedImpact?: string
  risk?: string
  citedKnowledge?: BoardCitation[]
  groupRef?: BoardGroupRef | null
  status: string
  rationale?: string
  rootCause?: string | null
  unlockCondition?: string | Record<string, unknown> | null
  unlockCandidate?: boolean
  unlockNote?: string | null
  dormantSnapshot?: Record<string, unknown> | null
  patchPath?: string | null
  reactivations?: number
  reviews?: BoardReview[]
  experiments?: string[]
  decisionHistory?: BoardDecisionRecord[]
  threadSnippet?: string | null
  createdAt?: string
  updatedAt?: string
}

export type BoardGuardResult = {
  metric: string
  name?: string
  value: number | null
  min?: number | null
  max?: number | null
  passed: boolean
}

export type BoardAccuracyCheck = {
  check: string
  value?: unknown
  min?: number
  max?: number
  passed: boolean
}

export type BoardAccuracyDetail = {
  suite?: string
  file?: string
  datasetSha256?: string | null
  sampleIdsSha256?: string | null
  jobBindingStatus?: string | null
  samplesCount?: number | null
  correctCount?: number | null
  errorCount?: number | null
  correctRate?: number | null
  passed?: boolean
  checks?: BoardAccuracyCheck[]
}

export type BoardExperiment = {
  id: string
  proposalId?: string | null
  track?: string
  parentVersion?: string | null
  kind: string
  jobId?: string | null
  evidenceJobId?: string | null
  runId?: string | null
  commitSha?: string | null
  configurationSha256?: string | null
  evidenceDir?: string | null
  status: string
  accuracyPassed?: boolean
  accuracyDetail?: BoardAccuracyDetail | null
  guardResults?: BoardGuardResult[]
  extraRankingConstraintsPassed?: boolean
  rankingRejectionReasons?: string[]
  cardVersion?: number
  ruleVersion?: number
  staleContract?: boolean
  verdicts?: {
    search_valid: boolean
    ranking_qualified: boolean
    target_met: boolean
  } | null
  recomputedMetrics?: Record<string, number> | null
  validatorDetails?: Record<string, unknown> | null
  primaryValue?: number | null
  summary?: string
  startedAt?: string
  updatedAt?: string
  finishedAt?: string | null
}

export type BoardUnrecordedNote = {
  id: string
  source?: string
  summary: string
  reportedBy?: string
  resolved?: boolean
  at: string
}

export type BoardMemberStatus = {
  name: string
  role?: string
  state: string
  detail?: string
  updatedAt?: string
}

export type BoardTimelineItem = {
  id: string
  lane: string
  category?: string
  jobState?: string
  track?: string
  label: string
  refId?: string
  groupRef?: BoardGroupRef | null
  startAt?: string
  endAt?: string
  at: string
}

export type BoardEnvProfile = {
  env?: string | null
  hardware?: string | null
  framework?: string | null
  queueTool?: string | null
  containerName?: string | null
  devices?: number | null
}

export type BoardEnvServer = {
  sshTarget?: string | null
  sshUser?: string | null
  queueTool?: string | null
}

export type BoardPackConfigMeta = {
  id?: string
  name?: string
  version?: string
  statuses?: string[] | null
  statusLabels?: Record<string, string> | null
  rootCauses?: Record<string, string[]> | null
  rootCauseLabels?: Record<string, string> | null
}

export type BoardData = {
  schemaVersion?: number
  project?: string
  pack?: string
  revision?: number
  updatedAt?: string | null
  scenario?: {
    pack?: string
    packConfig?: BoardPackConfigMeta | null
    objective?: string
    hardware?: string
    envProfile?: BoardEnvProfile | null
    envServer?: BoardEnvServer | null
    devices?: number | null
    workload?: Record<string, unknown>
    spec?: Record<string, unknown>
    constraints?: string[]
    guards?: { key?: string; metric?: string; name?: string; unit?: string; min?: number | null; max?: number | null }[]
    accuracyPolicy?: { suite?: string; min?: number; min_correct?: number; max_errors?: number } | null
    ruleVersion?: number
    primaryMetricKey?: string | null
    primaryMetricSpec?: Partial<BoardMetricSlot> | null
    secondaryMetricSpecs?: Partial<BoardMetricSlot>[]
    experimentCard?: {
      id?: string
      pack?: string
      path?: string | null
      env?: string
      cardVersion?: number
      sha256?: string
    } | null
  }
  mainline?: BoardTrackState
  tracks?: Record<string, BoardTrackState>
  packViews?: BoardPackViewSpec[]
  knowledgeSources?: BoardKnowledgeSource[]
  knowledgeStats?: BoardKnowledgeStat[]
  activeJob?: {
    state?: string
    jobId?: string | null
    experimentId?: string | null
    proposalId?: string | null
    summary?: string
  }
  currentTopic?: {
    id?: string
    track?: string
    title?: string
    status?: string
    lane?: string
  } | null
  topics?: BoardTopic[]
  proposals?: BoardProposal[]
  experiments?: BoardExperiment[]
  pendingDormantReview?: string[]
  unrecordedNotes?: BoardUnrecordedNote[]
  members?: BoardMemberStatus[]
  timeline?: BoardTimelineItem[]
}

export type BoardNpuCardSlot = {
  id: number
  state: 'available' | 'busy' | 'blocked' | 'unknown'
  rawState: string
  jobId?: string | null
  user?: string | null
}

export type BoardNpuQueueJob = {
  jobId: string
  user: string
  status: 'running' | 'queued' | 'stopping' | 'blocked' | 'finished' | 'failed' | 'cancelled' | 'unknown'
  rawStatus: string
  cards: string
  elapsed: string
  submittedAt: string
  name: string
  isOwnUser?: boolean
}

export type BoardNpuTargetSource = 'settings' | 'query' | 'board' | 'env_yaml' | 'none'

export type BoardNpuQueueSnapshot = {
  ok: boolean
  configured: boolean
  sshTarget: string | null
  sshUser: string | null
  queueTool: string
  targetSource?: BoardNpuTargetSource
  fetchedAt: string
  activeCount: number
  queuedCount: number
  blockedCount: number
  totalCount: number
  cards: BoardNpuCardSlot[]
  activeJobs: BoardNpuQueueJob[]
  recentJobs: BoardNpuQueueJob[]
  listRecognized?: boolean
  listIncomplete?: boolean
  expectedActiveCount?: number
  hasUnknownStatus?: boolean
  error: string | null
  recoveryCommand: string | null
}

export type BoardNpuQueueQuery = {
  sshTarget?: string | null
  sshUser?: string | null
  queueTool?: string | null
  envName?: string | null
  cardPath?: string | null
  fromEditor?: boolean
  force?: boolean
}

export type BoardHostCapabilities = {
  canOpenGroupMessage: boolean
  canReadGroupMessages: boolean
}

export type BoardSnapshotMessage = {
  ok: boolean
  path: string
  loadedAt: string
  watchHits: number
  board: BoardData | null
  error: string | null
  capabilities?: BoardHostCapabilities
  npuQueue?: BoardNpuQueueSnapshot | null
}

export type GroupActionResult = {
  ok: boolean
  supported?: boolean
  error?: string
  data?: unknown
  groupId?: string
  messageId?: string
}

declare module 'orca' {
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging into module 'orca' requires an interface
  interface PluginRequests {
    'board.get': { input: undefined; output: BoardSnapshotMessage }
    'board.refresh': { input: undefined; output: BoardSnapshotMessage }
    'board.setPath': { input: { path?: string } | undefined; output: BoardSnapshotMessage }
    'board.openGroupMessage': { input: BoardGroupRef; output: GroupActionResult }
    'board.readGroupMessages': {
      input: { groupId?: string; threadId?: string; limit?: number } | undefined
      output: GroupActionResult
    }
    'npu.queue.get': { input: BoardNpuQueueQuery | undefined; output: BoardNpuQueueSnapshot }
    'npu.queue.refresh': { input: BoardNpuQueueQuery | undefined; output: BoardNpuQueueSnapshot }
  }
  // oxlint-disable-next-line typescript/consistent-type-definitions -- declaration merging into module 'orca' requires an interface
  interface PluginPanelEvents {
    'board.updated': BoardSnapshotMessage
    'npu.queue.updated': BoardNpuQueueSnapshot
  }
}
