import { botGroupTurnReplyText, type BotGroup } from '#shared/bots/groups/bot-group'
import type { BotGroupTranscript } from '#shared/bots/groups/bot-group-transcript'
import { PLUGIN_HOST_API } from '#shared/plugins/workers/plugin-host-api'
import {
  PLUGIN_BOT_GROUP_LIST_LIMIT,
  PLUGIN_BOT_GROUP_MESSAGE_TEXT_MAX,
  PLUGIN_BOT_GROUP_MESSAGES_DEFAULT
} from '#shared/plugins/workers/plugin-host-api-bot-groups'
import { sliceAtCodeUnitLimit } from '#shared/text/surrogate-safe-text-slice'
import { maskStorePaths } from '../../../bots/groups/bot-group-store-path-mask'
import { bind, type BoundPluginHostMethod } from './plugin-host-method-bind'
import { PluginHostCallError } from './plugin-host-call-scope'

export type PluginBotGroupsService = {
  listGroups(): Promise<readonly BotGroup[]>
  listBotNames(): ReadonlyMap<string, string>
  readRoom(params: {
    groupId: string
    threadId?: string
    beforeSequence?: number
  }): Promise<BotGroupTranscript | null>
}

function sanitizeGroupText(text: string): string {
  return sliceAtCodeUnitLimit(
    maskStorePaths(text, '[attachment]'),
    PLUGIN_BOT_GROUP_MESSAGE_TEXT_MAX
  )
}

export const PLUGIN_BOT_GROUPS_HANDLERS = {
  'botGroups.list': bind(PLUGIN_HOST_API['botGroups.list'], async (_params, { services }) => {
    if (!services.botGroups) {
      return { groups: [] }
    }
    const [groups, botNames] = await Promise.all([
      services.botGroups.listGroups(),
      Promise.resolve(services.botGroups.listBotNames())
    ])
    return {
      groups: groups.slice(0, PLUGIN_BOT_GROUP_LIST_LIMIT).map((group) => ({
        id: group.id,
        name: sliceAtCodeUnitLimit(group.name, 256),
        replyMode: group.replyMode,
        members: group.members.map((member) => ({
          botId: member.botId,
          botName: sliceAtCodeUnitLimit(botNames.get(member.botId) ?? member.botId, 256)
        })),
        threads: (group.threads ?? []).map((thread) => ({
          id: thread.id,
          title: thread.title ? sliceAtCodeUnitLimit(thread.title, 256) : null
        })),
        createdAt: group.createdAt
      }))
    }
  }),
  'botGroups.readMessages': bind(
    PLUGIN_HOST_API['botGroups.readMessages'],
    async (params, { services }) => {
      if (!services.botGroups) {
        throw new PluginHostCallError('unavailable', 'bot groups are unavailable on this host')
      }
      const transcript = await services.botGroups.readRoom({
        groupId: params.groupId,
        threadId: params.threadId,
        beforeSequence: params.beforeSequence
      })
      if (!transcript) {
        throw new PluginHostCallError('action_failed', `no bot group has id ${params.groupId}`)
      }
      const limit = params.limit ?? PLUGIN_BOT_GROUP_MESSAGES_DEFAULT
      const sliced =
        transcript.messages.length > limit
          ? transcript.messages.slice(transcript.messages.length - limit)
          : transcript.messages
      const hasEarlier = transcript.hasEarlier || transcript.messages.length > limit
      return {
        groupId: params.groupId,
        threadId: params.threadId ?? null,
        messages: sliced.map((message) => ({
          id: message.id,
          sequence: message.sequence,
          author:
            message.author.kind === 'owner'
              ? { kind: 'owner' as const }
              : {
                  kind: 'bot' as const,
                  id: message.author.id,
                  name: sliceAtCodeUnitLimit(message.author.name, 256)
                },
          text: sanitizeGroupText(message.text),
          createdAt: message.createdAt,
          turns: message.turns.map((turn) => {
            const reply = botGroupTurnReplyText(turn.reply, turn.answer)
            return {
              operationId: turn.operationId,
              botId: turn.botId,
              botName: sliceAtCodeUnitLimit(turn.botName, 256),
              reply: reply === null ? null : sanitizeGroupText(reply),
              outcome: turn.outcome ?? null,
              error: turn.error ? sliceAtCodeUnitLimit(turn.error, 2048) : null
            }
          })
        })),
        hasEarlier
      }
    }
  ),
  'botGroups.openMessage': bind(
    PLUGIN_HOST_API['botGroups.openMessage'],
    async (params, { services }) => {
      if (!services.botGroups || !services.renderer) {
        throw new PluginHostCallError(
          'unavailable',
          'opening a bot group message requires an Orca desktop window'
        )
      }
      const groups = await services.botGroups.listGroups()
      const group = groups.find((entry) => entry.id === params.groupId)
      if (!group) {
        throw new PluginHostCallError('action_failed', `no bot group has id ${params.groupId}`)
      }
      if (
        params.threadId &&
        !(group.threads ?? []).some((thread) => thread.id === params.threadId)
      ) {
        throw new PluginHostCallError('action_failed', `no thread has id ${params.threadId}`)
      }
      await services.renderer.openBotGroupMessage({
        groupId: group.id,
        folderWorkspaceId: group.folderWorkspaceId,
        ...(params.threadId ? { threadId: params.threadId } : {}),
        ...(params.messageId ? { messageId: params.messageId } : {}),
        ...(params.sequence !== undefined ? { sequence: params.sequence } : {})
      })
      return { opened: true }
    }
  )
} satisfies Record<string, BoundPluginHostMethod>
