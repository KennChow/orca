import { z } from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { spec, WORKER_ONLY } from './plugin-host-method-spec'

/** Host API 1.11: controlled read-only bot group rooms, recent messages, and deep-link navigation. */

export const PLUGIN_BOT_GROUP_LIST_LIMIT = 200
export const PLUGIN_BOT_GROUP_MESSAGES_LIMIT = 100
export const PLUGIN_BOT_GROUP_MESSAGES_DEFAULT = 50
export const PLUGIN_BOT_GROUP_MESSAGE_TEXT_MAX = 32_000

const groupIdSchema = z.string().min(1).max(128)
const threadIdSchema = z.string().min(1).max(128)
const messageIdSchema = z.string().min(1).max(128)

const botGroupReplyModeSummarySchema = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('bot'), botId: z.string().max(128) }),
    z.object({ kind: z.literal('all') }),
    z.object({ kind: z.literal('mentions') })
  ])
)

const botGroupsListParams = lazyZodSchema(() => z.strictObject({}).optional())
const botGroupsListResult = lazyZodSchema(() =>
  z.object({
    groups: z
      .array(
        z.object({
          id: groupIdSchema,
          name: z.string().max(256),
          replyMode: botGroupReplyModeSummarySchema,
          members: z.array(
            z.object({
              botId: z.string().max(128),
              botName: z.string().max(256)
            })
          ),
          threads: z.array(
            z.object({
              id: threadIdSchema,
              title: z.string().max(256).nullable()
            })
          ),
          createdAt: z.number().finite()
        })
      )
      .max(PLUGIN_BOT_GROUP_LIST_LIMIT)
  })
)

const botGroupsReadMessagesParams = lazyZodSchema(() =>
  z.strictObject({
    groupId: groupIdSchema,
    threadId: threadIdSchema.optional(),
    beforeSequence: z.number().int().positive().optional(),
    limit: z.number().int().min(1).max(PLUGIN_BOT_GROUP_MESSAGES_LIMIT).optional()
  })
)

const botGroupsReadMessagesResult = lazyZodSchema(() =>
  z.object({
    groupId: groupIdSchema,
    threadId: threadIdSchema.nullable(),
    messages: z
      .array(
        z.object({
          id: messageIdSchema,
          sequence: z.number().int().nonnegative(),
          author: z.discriminatedUnion('kind', [
            z.object({ kind: z.literal('owner') }),
            z.object({ kind: z.literal('bot'), id: z.string().max(128), name: z.string().max(256) })
          ]),
          text: z.string().max(PLUGIN_BOT_GROUP_MESSAGE_TEXT_MAX),
          createdAt: z.number().finite(),
          turns: z.array(
            z.object({
              operationId: z.string().max(128),
              botId: z.string().max(128),
              botName: z.string().max(256),
              reply: z.string().max(PLUGIN_BOT_GROUP_MESSAGE_TEXT_MAX).nullable(),
              outcome: z.string().max(64).nullable(),
              error: z.string().max(2048).nullable()
            })
          )
        })
      )
      .max(PLUGIN_BOT_GROUP_MESSAGES_LIMIT),
    hasEarlier: z.boolean()
  })
)

const botGroupsOpenMessageParams = lazyZodSchema(() =>
  z.strictObject({
    groupId: groupIdSchema,
    threadId: threadIdSchema.optional(),
    messageId: messageIdSchema.optional(),
    sequence: z.number().int().positive().optional()
  })
)

const botGroupsOpenMessageResult = lazyZodSchema(() =>
  z.object({
    opened: z.boolean()
  })
)

export const PLUGIN_BOT_GROUPS_API = {
  'botGroups.list': spec({
    summary:
      'Lists local bot group rooms on this computer: id, name, reply mode, members and threads. Read-only; never exposes host paths or session tokens.',
    since: 11,
    scope: 'any-workspace',
    capability: 'bot-groups:read',
    mutation: false,
    surfaces: WORKER_ONLY,
    params: botGroupsListParams,
    result: botGroupsListResult
  }),
  'botGroups.readMessages': spec({
    summary:
      'Reads recent messages and bot replies from a local bot group room or thread. Read-only; supports paging older messages with `beforeSequence`.',
    since: 11,
    scope: 'any-workspace',
    capability: 'bot-groups:read',
    mutation: false,
    surfaces: WORKER_ONLY,
    params: botGroupsReadMessagesParams,
    result: botGroupsReadMessagesResult
  }),
  'botGroups.openMessage': spec({
    summary:
      'Opens and focuses a local bot group room tab in Orca, optionally scrolling to and briefly highlighting the message identified by `messageId` or `sequence`.',
    since: 11,
    scope: 'desktop',
    capability: 'bot-groups:read',
    mutation: true,
    surfaces: WORKER_ONLY,
    params: botGroupsOpenMessageParams,
    result: botGroupsOpenMessageResult
  })
}
