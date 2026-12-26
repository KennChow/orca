// `orca bot group`: local owner management of bot group rooms (list, show, create, edit, members, delete, read, send).
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { isAgentSessionProcessEnv } from '#shared/agent-session/lifecycle/launch/agent-session-caller-env'
import type { Bot } from '#shared/bot-types'
import type { BotGroup, BotGroupMessage, BotGroupReplyMode } from '#shared/bots/groups/bot-group'
import type { BotGroupTranscript } from '#shared/bots/groups/bot-group-transcript'
import {
  getOptionalPositiveIntegerFlag,
  getOptionalStringFlag,
  getPresentNonBlankRepeatedStringFlag,
  getPresentNonBlankStringFlag,
  getRequiredStringFlag
} from '../arguments/flags'
import { readMessageText } from '../chat-apps/chat-app-cli'
import type { CommandHandler, HandlerContext } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { callBots, type BotsListResult } from './bot'
import {
  botNameMap,
  formatBotGroupList,
  formatBotGroupSent,
  formatBotGroupShow,
  formatBotGroupTranscript
} from './bot-group-format'

function assertOwnerCliForGroup(client: HandlerContext['client']): void {
  if (isAgentSessionProcessEnv(process.env)) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Use the group chat as its human owner. Bots use the explicit question or handoff action.'
    )
  }
  if (client.isRemote) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Run `orca bot group` management commands on the host where the group lives.'
    )
  }
}

async function listBots(client: HandlerContext['client']): Promise<Bot[]> {
  return (await callBots<BotsListResult>(client, 'bots.list')).result.bots
}

async function listGroups(client: HandlerContext['client']): Promise<BotGroup[]> {
  return (await callBots<{ groups: BotGroup[] }>(client, 'bots.groups.list')).result.groups
}

function resolveBotId(bots: readonly Bot[], selector: string): string {
  const key = selector.trim()
  const lower = key.toLowerCase()
  const match =
    bots.find((bot) => bot.id === key) ?? bots.find((bot) => bot.name.toLowerCase() === lower)
  if (!match) {
    throw new RuntimeClientError('invalid_argument', `No bot named "${selector}".`)
  }
  return match.id
}

function resolveBotIds(bots: readonly Bot[], selectors: readonly string[]): string[] {
  const ids: string[] = []
  const seen = new Set<string>()
  for (const selector of selectors) {
    const id = resolveBotId(bots, selector)
    if (!seen.has(id)) {
      seen.add(id)
      ids.push(id)
    }
  }
  return ids
}

async function findGroup(client: HandlerContext['client'], selector: string): Promise<BotGroup> {
  const groups = await listGroups(client)
  const key = selector.trim()
  const byId = groups.find((group) => group.id === key)
  if (byId) {
    return byId
  }
  const lower = key.toLowerCase()
  const byName = groups.filter((group) => group.name.toLowerCase() === lower)
  if (byName.length === 1) {
    return byName[0]
  }
  if (byName.length > 1) {
    throw new RuntimeClientError(
      'invalid_argument',
      `Multiple bot groups named "${selector}". Pass the group id from \`orca bot group list\`.`
    )
  }
  throw new RuntimeClientError('invalid_argument', `No bot group matching "${selector}".`)
}

function parseReplyMode(
  raw: string | undefined,
  bots: readonly Bot[]
): BotGroupReplyMode | undefined {
  if (raw === undefined) {
    return undefined
  }
  const trimmed = raw.trim()
  if (trimmed === 'mentions') {
    return { kind: 'mentions' }
  }
  if (trimmed === 'all') {
    return { kind: 'all' }
  }
  if (trimmed.startsWith('bot:')) {
    const selector = trimmed.slice(4).trim()
    if (!selector) {
      throw new RuntimeClientError(
        'invalid_argument',
        '--reply-mode bot:<bot-name-or-id> requires a bot selector.'
      )
    }
    return { kind: 'bot', botId: resolveBotId(bots, selector) }
  }
  throw new RuntimeClientError(
    'invalid_argument',
    '--reply-mode must be mentions, all, or bot:<bot-name-or-id>.'
  )
}

async function readInstructionsFlag(
  flags: HandlerContext['flags'],
  cwd: string
): Promise<string | undefined> {
  const inline = getPresentNonBlankStringFlag(flags, 'instructions')
  const file = getPresentNonBlankStringFlag(flags, 'instructions-file')
  if (inline !== undefined && file !== undefined) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Pass either --instructions or --instructions-file, not both.'
    )
  }
  if (inline !== undefined) {
    return inline
  }
  if (file !== undefined) {
    const text = await readFile(resolve(cwd, file), 'utf8')
    if (!text.trim()) {
      throw new RuntimeClientError('invalid_argument', '--instructions-file is empty.')
    }
    return text
  }
  return undefined
}

export const BOT_GROUP_HANDLERS: Record<string, CommandHandler> = {
  'bot group list': async ({ client, json }) => {
    const [groupsResp, bots] = await Promise.all([
      callBots<{ groups: BotGroup[] }>(client, 'bots.groups.list'),
      listBots(client)
    ])
    const names = botNameMap(bots)
    printResult(groupsResp, json, ({ groups }) => formatBotGroupList(groups, names))
  },
  'bot group show': async ({ flags, client, json }) => {
    const selector = getRequiredStringFlag(flags, 'group')
    const [group, bots] = await Promise.all([findGroup(client, selector), listBots(client)])
    const names = botNameMap(bots)
    printResult(
      { id: 'local', ok: true, result: { group }, _meta: { runtimeId: 'local' } },
      json,
      ({ group: value }) => formatBotGroupShow(value, names)
    )
  },
  'bot group create': async ({ flags, client, cwd, json }) => {
    assertOwnerCliForGroup(client)
    const name = getRequiredStringFlag(flags, 'name')
    const memberSelectors = getPresentNonBlankRepeatedStringFlag(flags, 'member')
    if (memberSelectors.length === 0) {
      throw new RuntimeClientError('invalid_argument', 'Pass at least one --member <bot>.')
    }
    const sharedInstructions = await readInstructionsFlag(flags, cwd)
    const bots = await listBots(client)
    const botIds = resolveBotIds(bots, memberSelectors)
    const replyMode = parseReplyMode(getPresentNonBlankStringFlag(flags, 'reply-mode'), bots)
    const openTab = flags.get('open-tab') === true ? true : undefined
    const response = await callBots<{ group: BotGroup }>(client, 'bots.groups.create', {
      name,
      botIds,
      ...(replyMode ? { replyMode } : {}),
      ...(sharedInstructions !== undefined ? { sharedInstructions } : {}),
      ...(openTab !== undefined ? { openTab } : {})
    })
    const names = botNameMap(bots)
    printResult(response, json, ({ group }) => formatBotGroupShow(group, names))
  },
  'bot group edit': async ({ flags, client, cwd, json }) => {
    assertOwnerCliForGroup(client)
    const selector = getRequiredStringFlag(flags, 'group')
    const name = getPresentNonBlankStringFlag(flags, 'name')
    const rawReplyMode = getPresentNonBlankStringFlag(flags, 'reply-mode')
    const clearInstructions = flags.get('clear-instructions') === true
    const nextInstructions = await readInstructionsFlag(flags, cwd)
    if (clearInstructions && nextInstructions !== undefined) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Do not combine --clear-instructions with --instructions or --instructions-file.'
      )
    }
    const sharedInstructions = clearInstructions ? null : nextInstructions
    if (name === undefined && rawReplyMode === undefined && sharedInstructions === undefined) {
      throw new RuntimeClientError(
        'invalid_argument',
        'Pass --name, --reply-mode, --instructions, --instructions-file, or --clear-instructions.'
      )
    }
    const [group, bots] = await Promise.all([findGroup(client, selector), listBots(client)])
    const replyMode = parseReplyMode(rawReplyMode, bots)
    const response = await callBots<{ group: BotGroup }>(client, 'bots.groups.update', {
      groupId: group.id,
      revision: group.revision,
      ...(name !== undefined ? { name } : {}),
      ...(replyMode ? { replyMode } : {}),
      ...(sharedInstructions !== undefined ? { sharedInstructions } : {})
    })
    const names = botNameMap(bots)
    printResult(response, json, ({ group: updated }) => formatBotGroupShow(updated, names))
  },
  'bot group add-member': async ({ flags, client, json }) => {
    assertOwnerCliForGroup(client)
    const selector = getRequiredStringFlag(flags, 'group')
    const memberSelectors = getPresentNonBlankRepeatedStringFlag(flags, 'member')
    if (memberSelectors.length === 0) {
      throw new RuntimeClientError('invalid_argument', 'Pass at least one --member <bot>.')
    }
    const [group, bots] = await Promise.all([findGroup(client, selector), listBots(client)])
    const existingIds = group.members.map((member) => member.botId)
    const nextIds = [...existingIds]
    for (const id of resolveBotIds(bots, memberSelectors)) {
      if (!nextIds.includes(id)) {
        nextIds.push(id)
      }
    }
    const response = await callBots<{ group: BotGroup }>(client, 'bots.groups.update', {
      groupId: group.id,
      revision: group.revision,
      botIds: nextIds
    })
    const names = botNameMap(bots)
    printResult(response, json, ({ group: updated }) => formatBotGroupShow(updated, names))
  },
  'bot group rm-member': async ({ flags, client, json }) => {
    assertOwnerCliForGroup(client)
    const selector = getRequiredStringFlag(flags, 'group')
    const memberSelectors = getPresentNonBlankRepeatedStringFlag(flags, 'member')
    if (memberSelectors.length === 0) {
      throw new RuntimeClientError('invalid_argument', 'Pass at least one --member <bot>.')
    }
    const [group, bots] = await Promise.all([findGroup(client, selector), listBots(client)])
    const removeSet = new Set(resolveBotIds(bots, memberSelectors))
    const nextIds = group.members.map((member) => member.botId).filter((id) => !removeSet.has(id))
    if (nextIds.length === 0) {
      throw new RuntimeClientError(
        'invalid_argument',
        'A bot group must keep at least one member; use `orca bot group delete` to remove the group.'
      )
    }
    const response = await callBots<{ group: BotGroup }>(client, 'bots.groups.update', {
      groupId: group.id,
      revision: group.revision,
      botIds: nextIds
    })
    const names = botNameMap(bots)
    printResult(response, json, ({ group: updated }) => formatBotGroupShow(updated, names))
  },
  'bot group delete': async ({ flags, client, json }) => {
    assertOwnerCliForGroup(client)
    const selector = getRequiredStringFlag(flags, 'group')
    const group = await findGroup(client, selector)
    const response = await callBots<{ deleted: boolean }>(client, 'bots.groups.delete', {
      groupId: group.id
    })
    printResult(response, json, () => `Deleted bot group ${group.name} (${group.id}).`)
  },
  'bot group read': async ({ flags, client, json }) => {
    assertOwnerCliForGroup(client)
    const selector = getRequiredStringFlag(flags, 'group')
    const group = await findGroup(client, selector)
    const threadId = getOptionalStringFlag(flags, 'thread')
    const beforeSequence = getOptionalPositiveIntegerFlag(flags, 'before')
    const response = await callBots<BotGroupTranscript>(client, 'bots.groups.read', {
      groupId: group.id,
      ...(threadId ? { threadId } : {}),
      ...(beforeSequence !== undefined ? { beforeSequence } : {}),
      includeReplies: true
    })
    printResult(response, json, formatBotGroupTranscript)
  },
  'bot group send': async ({ flags, client, cwd, json }) => {
    assertOwnerCliForGroup(client)
    const selector = getRequiredStringFlag(flags, 'group')
    const text = await readMessageText(flags, cwd, true)
    const followUps = getPresentNonBlankStringFlag(flags, 'follow-ups')
    if (followUps !== undefined && followUps !== 'steer' && followUps !== 'queue') {
      throw new RuntimeClientError('invalid_argument', '--follow-ups must be steer or queue.')
    }
    const threadId = getOptionalStringFlag(flags, 'thread')
    const group = await findGroup(client, selector)
    const response = await callBots<{ message: BotGroupMessage }>(client, 'bots.groups.send', {
      groupId: group.id,
      revision: group.revision,
      ...(threadId ? { threadId } : {}),
      messageId: randomUUID(),
      text,
      ...(followUps ? { followUps } : {})
    })
    printResult(response, json, ({ message }) => formatBotGroupSent(group, message))
  }
}
