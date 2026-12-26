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

export type BoardExperiment = {
  id: string
  proposalId?: string | null
  track?: string
  kind: string
  jobId?: string | null
  commitSha?: string | null
  configurationSha256?: string | null
  evidenceDir?: string | null
  status: string
  accuracyPassed?: boolean
  cardVersion?: number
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
  label: string
  refId?: string
  groupRef?: BoardGroupRef | null
  startAt?: string
  endAt?: string
  at: string
}

export type BoardData = {
  schemaVersion?: number
  project?: string
  pack?: string
  revision?: number
  updatedAt?: string | null
  scenario?: {
    pack?: string
    objective?: string
    hardware?: string
    workload?: Record<string, unknown>
    spec?: Record<string, unknown>
    constraints?: string[]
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
}

export type GroupActionResult = {
  ok: boolean
  data?: unknown
  error?: string
}

declare module 'orca' {
  type PluginRequests = {
    'board.get': { output: BoardSnapshotMessage }
    'board.refresh': { output: BoardSnapshotMessage }
    'board.setPath': { input: { path: string }; output: BoardSnapshotMessage }
    'board.openGroupMessage': { input: BoardGroupRef; output: GroupActionResult }
    'board.readGroupMessages': {
      input: { groupId: string; threadId?: string; limit?: number }
      output: GroupActionResult
    }
  }
  type PluginPanelEvents = {
    'board.updated': BoardSnapshotMessage
  }
}
