import { describe, expect, it, vi } from 'vitest'
import type { BotGroup } from '#shared/bots/groups/bot-group'
import type { BotGroupTranscript } from '#shared/bots/groups/bot-group-transcript'
import { createMockHost } from '#shared/plugins/declarative/testing/testing-host'
import {
  PLUGIN_BOT_GROUPS_HANDLERS,
  type PluginBotGroupsService
} from './plugin-host-bot-groups-bindings'
import type { PluginHostServices } from './plugin-host-method-bindings'
import type { PluginHostMethodContext } from './plugin-host-method-bind'

const GROUP: BotGroup = {
  id: 'grp-1',
  name: 'Serving Team',
  hostId: 'local',
  revision: 3,
  folder: 'group-serving',
  folderWorkspaceId: 'fw-group-1',
  createdAt: 1_700_000_000_000,
  members: [
    { botId: 'b1', sessionId: 'bot-group-member-1' },
    { botId: 'b2', sessionId: 'bot-group-member-2' }
  ],
  threads: [{ id: 'thr-1', createdAt: 1_700_000_010_000, members: [], title: 'Round 4' }],
  replyMode: { kind: 'mentions' }
}

const TRANSCRIPT: BotGroupTranscript = {
  group: GROUP,
  hasEarlier: false,
  messages: [
    {
      id: 'msg-1',
      groupId: 'grp-1',
      sequence: 1,
      author: { kind: 'owner' },
      text: 'Kick off P-005 check',
      createdAt: 1_700_000_100_000,
      turns: [
        {
          operationId: 'op-1',
          botId: 'b1',
          botName: 'Coordinator',
          avatar: null,
          agent: 'claude',
          sessionId: 'bot-group-member-1',
          reply: 'Started Round 4.',
          outcome: 'success'
        }
      ]
    },
    {
      id: 'msg-2',
      groupId: 'grp-1',
      sequence: 2,
      author: { kind: 'bot', id: 'b2', name: 'Reviewer' },
      text: 'See /Users/me/Library/Application Support/orca/attachments/att-1.png',
      createdAt: 1_700_000_200_000,
      turns: []
    }
  ]
}

function makeCtx(overrides: Partial<PluginHostServices> = {}): PluginHostMethodContext {
  const botGroups: PluginBotGroupsService = {
    listGroups: async () => [GROUP],
    listBotNames: () =>
      new Map([
        ['b1', 'Coordinator'],
        ['b2', 'Reviewer']
      ]),
    readRoom: async ({ groupId }) => (groupId === GROUP.id ? TRANSCRIPT : null)
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: tests exercise only botGroups and renderer on PluginHostServices.
  const services = { botGroups, ...overrides } as PluginHostServices
  return {
    pluginId: 'acme.board',
    surface: 'worker',
    services,
    scope: { assertActive: () => {} }
  }
}

async function invoke(
  method: keyof typeof PLUGIN_BOT_GROUPS_HANDLERS,
  params: unknown,
  ctx: PluginHostMethodContext
): Promise<unknown> {
  const prepared = PLUGIN_BOT_GROUPS_HANDLERS[method].prepare(params)
  if (!prepared.ok) {
    throw new Error(`Invalid params: ${prepared.issue}`)
  }
  const result = await prepared.execute(ctx)
  if (!result) {
    throw new Error(`Result failed schema validation for ${method}`)
  }
  return result.value
}

describe('plugin host botGroups bindings', () => {
  it('lists sanitized bot groups without host folder paths or member sessions', async () => {
    const result = await invoke('botGroups.list', {}, makeCtx())
    expect(result).toEqual({
      groups: [
        {
          id: 'grp-1',
          name: 'Serving Team',
          replyMode: { kind: 'mentions' },
          members: [
            { botId: 'b1', botName: 'Coordinator' },
            { botId: 'b2', botName: 'Reviewer' }
          ],
          threads: [{ id: 'thr-1', title: 'Round 4' }],
          createdAt: 1_700_000_000_000
        }
      ]
    })
  })

  it('reads recent group messages with limit and reports hasEarlier when truncated', async () => {
    const result = await invoke('botGroups.readMessages', { groupId: 'grp-1', limit: 1 }, makeCtx())
    expect(result).toMatchObject({
      groupId: 'grp-1',
      threadId: null,
      hasEarlier: true,
      messages: [
        {
          id: 'msg-2',
          sequence: 2,
          author: { kind: 'bot', id: 'b2', name: 'Reviewer' }
        }
      ]
    })
  })

  it('opens a target group message through renderer navigation after verifying membership', async () => {
    const openBotGroupMessage = vi.fn(async () => {})
    const ctx = makeCtx({
      renderer: {
        openFile: vi.fn(async () => {}),
        runAction: vi.fn(async () => {}),
        openFolderWorkspace: vi.fn(async () => {}),
        openBotGroupMessage
      }
    })
    const result = await invoke(
      'botGroups.openMessage',
      { groupId: 'grp-1', threadId: 'thr-1', messageId: 'msg-1', sequence: 1 },
      ctx
    )
    expect(result).toEqual({ opened: true })
    expect(openBotGroupMessage).toHaveBeenCalledWith({
      groupId: 'grp-1',
      folderWorkspaceId: 'fw-group-1',
      threadId: 'thr-1',
      messageId: 'msg-1',
      sequence: 1
    })
    await expect(invoke('botGroups.openMessage', { groupId: 'missing' }, ctx)).rejects.toThrow(
      'no bot group has id missing'
    )
  })

  it('refuses botGroups calls unless bot-groups:read capability is consented', async () => {
    const hostWithout = createMockHost({ capabilities: [] }, [])
    await expect(hostWithout.worker.call('botGroups.list')).rejects.toThrow()
    expect(hostWithout.refusals[0]?.code).toBe('capability_denied')

    const hostWith = createMockHost({ capabilities: ['bot-groups:read'] }, ['bot-groups:read'])
    await expect(hostWith.worker.call('botGroups.list')).resolves.toEqual({ groups: [] })
  })
})
