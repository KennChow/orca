import type { Bot } from '#shared/bot-types'
import {
  botGroupTurnReplyText,
  type BotGroup,
  type BotGroupMessage,
  type BotGroupReplyMode
} from '#shared/bots/groups/bot-group'
import type { BotGroupTranscript } from '#shared/bots/groups/bot-group-transcript'
import { escapeTerminalControlCharacters } from '#shared/terminal/output/terminal-control-character-escape'

export function formatReplyMode(
  mode: BotGroupReplyMode,
  botNames: ReadonlyMap<string, string>
): string {
  if (mode.kind === 'bot') {
    return `bot:${botNames.get(mode.botId) ?? mode.botId}`
  }
  return mode.kind
}

export function formatBotGroupList(
  groups: readonly BotGroup[],
  botNames: ReadonlyMap<string, string>
): string {
  if (groups.length === 0) {
    return 'No bot groups.'
  }
  return groups
    .map((group) => {
      const names = group.members.map((m) => botNames.get(m.botId) ?? m.botId).join(', ')
      const mode = formatReplyMode(group.replyMode, botNames)
      return `${group.id}  ${escapeTerminalControlCharacters(group.name, true)}  replyMode=${mode}  rev=${group.revision}  members=[${names}]`
    })
    .join('\n')
}

export function formatBotGroupShow(group: BotGroup, botNames: ReadonlyMap<string, string>): string {
  const lines = [
    `Name: ${escapeTerminalControlCharacters(group.name, true)}`,
    `ID: ${group.id}`,
    `Revision: ${group.revision}`,
    `Reply mode: ${formatReplyMode(group.replyMode, botNames)}`,
    ...(group.sharedInstructions
      ? [`Shared instructions: ${group.sharedInstructions.length} chars`]
      : []),
    `Members (${group.members.length}):`
  ]
  for (const member of group.members) {
    const name = botNames.get(member.botId) ?? member.botId
    lines.push(`  - ${name} (${member.botId})  seat=${member.sessionId}`)
  }
  if (group.threads?.length) {
    lines.push(`Threads (${group.threads.length}):`)
    for (const thread of group.threads) {
      const title = thread.title
        ? escapeTerminalControlCharacters(thread.title, true)
        : '(untitled)'
      lines.push(`  - ${thread.id}  ${title}`)
    }
  }
  return lines.join('\n')
}

export function formatBotGroupTranscript(transcript: BotGroupTranscript): string {
  if (transcript.messages.length === 0) {
    return 'No messages.'
  }
  const lines: string[] = []
  for (const msg of transcript.messages) {
    const author = msg.author.kind === 'owner' ? 'owner' : msg.author.name
    const stamp = new Date(msg.createdAt).toISOString()
    lines.push(`[#${msg.sequence} ${stamp}] ${author}: ${msg.text}`)
    for (const turn of msg.turns) {
      const reply = botGroupTurnReplyText(turn.reply, turn.answer)
      if (reply) {
        lines.push(`  -> ${turn.botName}: ${reply}`)
      } else if (turn.error) {
        lines.push(`  -> ${turn.botName} [error]: ${turn.error}`)
      } else {
        lines.push(`  -> ${turn.botName} [${turn.outcome ?? 'running'}]`)
      }
    }
  }
  if (transcript.hasEarlier) {
    lines.push(`(Earlier messages exist; pass --before ${transcript.messages[0]?.sequence})`)
  }
  return lines.join('\n')
}

export function formatBotGroupSent(group: BotGroup, message: BotGroupMessage): string {
  const targets = message.turns.map((turn) => turn.botName)
  const woken = targets.length > 0 ? ` (woke: ${targets.join(', ')})` : ''
  return `Sent message #${message.sequence} (${message.id}) to ${group.name}${woken}.`
}

export function botNameMap(bots: readonly Bot[]): Map<string, string> {
  return new Map(bots.map((bot) => [bot.id, bot.name]))
}
