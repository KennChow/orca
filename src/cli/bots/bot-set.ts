import { BOT_AGENTS, BOT_HELD_BACK_AGENTS, isBotAgent, type Bot } from '../../shared/bot-types'
import { readInjectedBotToken } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { BotSetupEditSchema, type BotSetupEdit } from '../../shared/rpc-contract/bots-params'
import {
  getPresentNonBlankRepeatedStringFlag,
  getPresentNonBlankStringFlag,
  getRequiredStringFlag
} from '../arguments/flags'
import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { callBots, findBot } from './bot'
import { resolveSkillProjectRepoIds } from './bot-skill-project-args'

const defaultToNull = (value: string) => (value.toLowerCase() === 'default' ? null : value)
function invalid(message: string): never {
  throw new RuntimeClientError('invalid_argument', message)
}

function parseBotSetSetupEdit(flags: Map<string, string | boolean>): BotSetupEdit | undefined {
  const rawAgent = getPresentNonBlankStringFlag(flags, 'agent')
  const rawModel = getPresentNonBlankStringFlag(flags, 'model')
  const rawEffort = getPresentNonBlankStringFlag(flags, 'effort')
  if (rawAgent === undefined && rawModel === undefined && rawEffort === undefined) {
    return undefined
  }
  if (rawAgent === 'bot') {
    invalid(`--agent bot is only for bot automations; pass one of: ${BOT_AGENTS.join(', ')}.`)
  }
  if (rawAgent !== undefined && !isBotAgent(rawAgent)) {
    const heldBack = BOT_HELD_BACK_AGENTS.some((entry) => entry === rawAgent)
    invalid(
      `Bots can't run on ${rawAgent}${heldBack ? ' yet' : ''}; use one of: ${BOT_AGENTS.join(', ')}.`
    )
  }
  const parsed = BotSetupEditSchema.safeParse({
    ...(rawAgent !== undefined ? { agent: rawAgent } : {}),
    ...(rawModel !== undefined ? { model: defaultToNull(rawModel) } : {}),
    ...(rawEffort !== undefined ? { effort: defaultToNull(rawEffort) } : {})
  })
  if (!parsed.success) {
    invalid(parsed.error.issues[0]?.message ?? 'Invalid launch choice')
  }
  return parsed.data
}

const isUnsupportedSetupEditError = (error: unknown) =>
  error instanceof RuntimeClientError &&
  error.code === 'invalid_argument' &&
  /unrecognized key.*setupEdit/i.test(error.message)

export const BOT_SET_HANDLERS: Record<string, CommandHandler> = {
  'bot set': async ({ flags, client, cwd, json }) => {
    const setupEdit = parseBotSetSetupEdit(flags)
    const replaceSkillSelectors = getPresentNonBlankRepeatedStringFlag(flags, 'skill-project')
    const addSkillSelectors = getPresentNonBlankRepeatedStringFlag(flags, 'add-skill-project')
    const removeSkillSelectors = getPresentNonBlankRepeatedStringFlag(flags, 'rm-skill-project')
    const clearSkillProjects = flags.get('clear-skill-projects') === true
    const hasSkillProjectEdit =
      replaceSkillSelectors.length > 0 ||
      addSkillSelectors.length > 0 ||
      removeSkillSelectors.length > 0 ||
      clearSkillProjects
    if (!setupEdit && !hasSkillProjectEdit) {
      invalid(
        'Pass --agent, --model, --effort, --skill-project, --add-skill-project, --rm-skill-project, or --clear-skill-projects.'
      )
    }
    if (
      (replaceSkillSelectors.length > 0 || clearSkillProjects) &&
      (addSkillSelectors.length > 0 ||
        removeSkillSelectors.length > 0 ||
        (replaceSkillSelectors.length > 0 && clearSkillProjects))
    ) {
      invalid(
        'Combine either --skill-project alone, --clear-skill-projects alone, or --add-skill-project / --rm-skill-project.'
      )
    }
    const bot = await findBot(client, getRequiredStringFlag(flags, 'bot'))
    let skillProjects: string[] | undefined
    if (clearSkillProjects) {
      skillProjects = []
    } else if (replaceSkillSelectors.length > 0) {
      skillProjects = await resolveSkillProjectRepoIds(client, replaceSkillSelectors, cwd)
    } else if (addSkillSelectors.length > 0 || removeSkillSelectors.length > 0) {
      const [toAdd, toRemove] = await Promise.all([
        resolveSkillProjectRepoIds(client, addSkillSelectors, cwd),
        resolveSkillProjectRepoIds(client, removeSkillSelectors, cwd)
      ])
      const removeSet = new Set(toRemove)
      const next = (bot.skillProjects ?? []).filter((id) => !removeSet.has(id))
      for (const id of toAdd) {
        if (!next.includes(id)) {
          next.push(id)
        }
      }
      skillProjects = next
    }
    const botToken = !client.isRemote ? readInjectedBotToken() : undefined
    let result: Awaited<ReturnType<typeof callBots<{ bot: Bot }>>>
    try {
      result = await callBots<{ bot: Bot }>(client, 'bots.update', {
        botId: bot.id,
        ...(botToken ? { botToken } : {}),
        updates: {
          ...(setupEdit ? { setupEdit } : {}),
          ...(skillProjects !== undefined ? { skillProjects } : {})
        }
      })
    } catch (error) {
      if (isUnsupportedSetupEditError(error)) {
        throw new RuntimeClientError(
          'incompatible_runtime',
          'The host running this bot is on an older Orca build that does not support validated bot setup edits yet. Update Orca on that host and try again.'
        )
      }
      throw error
    }
    printResult(result, json, ({ bot: updated }) => {
      const parts: string[] = []
      if (setupEdit) {
        const model = updated.launch?.model ?? 'the default model'
        const effort = updated.launch?.options?.effort
        parts.push(
          `Updated ${updated.name}'s default for future chats and automations to ${updated.agent} with ${model}${effort ? ` (effort ${effort})` : ''}.`
        )
      }
      if (skillProjects !== undefined) {
        const count = updated.skillProjects?.length ?? 0
        parts.push(
          count === 0
            ? `Cleared ${updated.name}'s linked skill projects.`
            : `Linked ${count} skill project${count === 1 ? '' : 's'} to ${updated.name}: ${updated.skillProjects!.join(', ')}.`
        )
      }
      return parts.join(' ')
    })
  }
}
