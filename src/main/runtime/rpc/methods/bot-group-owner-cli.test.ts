import { describe, expect, it, vi } from 'vitest'
import { BotGroupCreate } from '#shared/bots/groups/bot-group'
import { isAgentSessionProcessEnv } from '#shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { OrcaRuntimeService } from '../../orca-runtime'
import {
  DESKTOP_RPC_CALLER,
  isAgentRpcCaller,
  LOCAL_CLI_RPC_CALLER,
  LOCAL_OWNER_CLI_RPC_CALLER
} from '../callers/rpc-caller-identity'
import { RpcDispatcher } from '../dispatcher'
import { resolveLocalCliCaller } from '../server/local-rpc-requests'
import { BOT_METHODS } from './bots'
import { assertBotGroupOwner } from './bot-groups'

describe('local owner CLI caller boundary', () => {
  it('stamps owner CLI only when localOwnerCli is true without agent/bot evidence', () => {
    expect(
      resolveLocalCliCaller({
        id: '1',
        authToken: 'tok',
        method: 'bots.create',
        params: { name: 'Coordinator' },
        localOwnerCli: true
      })
    ).toEqual(LOCAL_OWNER_CLI_RPC_CALLER)

    expect(
      resolveLocalCliCaller({
        id: '2',
        authToken: 'tok',
        method: 'bots.create',
        params: { name: 'Coordinator' }
      })
    ).toEqual(LOCAL_CLI_RPC_CALLER)

    for (const bad of [
      {
        orchestrationCompatibilityEvidence: { agentSessionId: 'orca_session_id:123' },
        params: { name: 'Bot' }
      },
      {
        orchestrationCompatibilityEvidence: { terminalHandle: 'structworker_abc' },
        params: { name: 'Bot' }
      },
      { params: { callerSessionId: 'orca_session_id:123' } },
      { params: { botToken: 'bot-tok-1' } },
      { params: { callerAgentSessionId: 'orca_session_id:123' } }
    ]) {
      expect(
        resolveLocalCliCaller({
          id: '3',
          authToken: 'tok',
          method: 'bots.groups.create',
          localOwnerCli: true,
          ...bad
        })
      ).toEqual(LOCAL_CLI_RPC_CALLER)
    }
  })

  it('detects bot and structured session env markers', () => {
    expect(isAgentSessionProcessEnv({})).toBe(false)
    expect(isAgentSessionProcessEnv({ ORCA_TERMINAL_HANDLE: 'term_user1' })).toBe(false)
    expect(isAgentSessionProcessEnv({ ORCA_STRUCTURED_SESSION: '1' })).toBe(true)
    expect(isAgentSessionProcessEnv({ ORCA_AGENT_SESSION_ID: 'sess-1' })).toBe(true)
    expect(isAgentSessionProcessEnv({ ORCA_BOT_TOOLS_TOKEN: 'tok-1' })).toBe(true)
    expect(isAgentSessionProcessEnv({ ORCA_TERMINAL_HANDLE: 'structworker_1' })).toBe(true)
  })

  it('keeps isAgentRpcCaller true for local owner CLI so bots.delete stays desktop/phone only', async () => {
    expect(isAgentRpcCaller(LOCAL_OWNER_CLI_RPC_CALLER)).toBe(true)
    const runtime = new OrcaRuntimeService(null)
    vi.spyOn(runtime.bots, 'list').mockReturnValue([])
    const remove = vi.spyOn(runtime.bots, 'delete').mockResolvedValue({ deleted: true })
    const response = await new RpcDispatcher({ runtime, methods: BOT_METHODS }).dispatch(
      { id: 'r1', authToken: 't', method: 'bots.delete', params: { botId: 'bot-1' } },
      { caller: LOCAL_OWNER_CLI_RPC_CALLER }
    )
    expect(response.ok).toBe(false)
    expect(remove).not.toHaveBeenCalled()
  })

  it('gates bots.create to desktop or direct local owner CLI, never bots or CLI offer acceptance', async () => {
    const runtime = new OrcaRuntimeService(null)
    vi.spyOn(runtime.bots, 'assertEnabled').mockImplementation(() => {})
    const create = vi.spyOn(runtime.bots, 'create').mockResolvedValue({
      id: 'bot-1',
      name: 'Coord',
      hostId: 'local',
      agent: 'claude',
      avatar: 'mascot:orca',
      folder: 'coord',
      folderWorkspaceId: 'fw-1',
      paused: false,
      notifications: { needsPermission: true, taskComplete: true, couldNotFinish: true },
      members: [],
      slack: null,
      chatSessionId: null,
      firstRun: true,
      linear: null,
      github: null,
      createdAt: 1,
      updatedAt: 1
    })
    const dispatcher = new RpcDispatcher({ runtime, methods: BOT_METHODS })

    const botAttempt = await dispatcher.dispatch(
      {
        id: 'c1',
        authToken: 't',
        method: 'bots.create',
        params: { name: 'Coord', noKickoff: true }
      },
      { caller: LOCAL_CLI_RPC_CALLER }
    )
    expect(botAttempt.ok).toBe(false)

    const offerAttempt = await dispatcher.dispatch(
      {
        id: 'c2',
        authToken: 't',
        method: 'bots.create',
        params: { name: 'Coord', fromOffer: { botId: 'b0', offerId: 'o1' } }
      },
      { caller: LOCAL_OWNER_CLI_RPC_CALLER }
    )
    expect(offerAttempt.ok).toBe(false)

    const ownerCliAttempt = await dispatcher.dispatch(
      {
        id: 'c3',
        authToken: 't',
        method: 'bots.create',
        params: { name: 'Coord', soul: '# Coord\n', noKickoff: true }
      },
      { caller: LOCAL_OWNER_CLI_RPC_CALLER }
    )
    expect(ownerCliAttempt.ok).toBe(true)
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('gates bot group ownership to desktop, human paired device, and direct local owner CLI', () => {
    expect(() => assertBotGroupOwner({ caller: DESKTOP_RPC_CALLER })).not.toThrow()
    expect(() =>
      assertBotGroupOwner({ caller: { kind: 'paired-device', deviceId: 'dev-1' } })
    ).not.toThrow()
    expect(() => assertBotGroupOwner({ caller: LOCAL_OWNER_CLI_RPC_CALLER })).not.toThrow()
    expect(() => assertBotGroupOwner({ caller: LOCAL_CLI_RPC_CALLER })).toThrow()
    expect(() =>
      assertBotGroupOwner({ caller: { kind: 'paired-device', deviceId: 'dev-1', agent: true } })
    ).toThrow()
  })

  it('accepts optional replyMode on BotGroupCreate', () => {
    const parsed = BotGroupCreate.parse({
      name: 'Serving Team',
      botIds: ['b1', 'b2'],
      replyMode: { kind: 'mentions' }
    })
    expect(parsed.replyMode).toEqual({ kind: 'mentions' })
  })
})
