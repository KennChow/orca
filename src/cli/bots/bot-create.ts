// `orca bot create`: local owner creates a bot directly, or a bot proposes one via `--offer`.
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import * as z from 'zod'
import {
  isAgentSessionProcessEnv,
  readInjectedAgentSessionId
} from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { BOT_AGENTS, isBotAgent, type Bot, type BotAgent } from '../../shared/bot-types'
import {
  BOTS_CREATE_OFFER_AGENT_RUNTIME_CAPABILITY,
  BOTS_CREATE_OFFER_DESTINATION_RUNTIME_CAPABILITY,
  BOTS_CREATE_OFFER_LAUNCH_RUNTIME_CAPABILITY
} from '../../shared/bot-runtime-capabilities'
import type { BotLaunch } from '../../shared/bots/chats/bot-launch'
import { applyBotAgentSetupEdit } from './bot-agent-setup-edit'
import { BOT_TEMPLATES, botTemplate } from '../../shared/bots/create/bot-templates'
import type { CommandHandler } from '../dispatch/dispatch'
import {
  getOptionalStringFlag,
  getPresentStringFlag,
  getRepeatedStringFlag,
  getRequiredStringFlag
} from '../arguments/flags'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import type { RuntimeClient } from '../runtime/client'
import { callBots } from './bot'
import { handedWorkspacesOf } from './bot-create-workspaces'
import { resolveSkillProjectRepoIds } from './bot-skill-project-args'

const OfferHostStatus = z.object({ capabilities: z.array(z.string()).optional() })

function agentFlag(value: string | undefined): BotAgent | undefined {
  if (value !== undefined && !isBotAgent(value)) {
    throw new RuntimeClientError('invalid_argument', `--agent is one of: ${BOT_AGENTS.join(', ')}`)
  }
  return value
}

function createOffer(
  client: RuntimeClient,
  params: Record<string, unknown> & { agent?: BotAgent; launch?: BotLaunch; on?: string }
) {
  if (params.agent === undefined && params.launch === undefined && params.on === undefined) {
    return callBots<{ offered: boolean; message: string }>(client, 'bots.createOffer', params)
  }
  return client.call<{ offered: boolean; message: string }>('bots.createOffer', params, {
    requestSelection: {
      paramsForStatus: (raw) => {
        const status = OfferHostStatus.safeParse(raw)
        if (!status.success) {
          throw new RuntimeClientError(
            'invalid_runtime_response',
            'The Orca host returned an invalid status response.'
          )
        }
        if (
          params.on !== undefined &&
          !status.data.capabilities?.includes(BOTS_CREATE_OFFER_DESTINATION_RUNTIME_CAPABILITY)
        ) {
          throw new RuntimeClientError(
            'incompatible_runtime',
            'The Orca running this chat can’t put a server on a bot offer yet. Update Orca there before using --on.'
          )
        }
        if (
          params.launch !== undefined &&
          !status.data.capabilities?.includes(BOTS_CREATE_OFFER_LAUNCH_RUNTIME_CAPABILITY)
        ) {
          throw new RuntimeClientError(
            'incompatible_runtime',
            'This Orca can’t put a model or effort on a card yet. Update Orca, or leave out --model and --effort.'
          )
        }
        if (
          params.agent !== undefined &&
          !status.data.capabilities?.includes(BOTS_CREATE_OFFER_AGENT_RUNTIME_CAPABILITY)
        ) {
          throw new RuntimeClientError(
            'incompatible_runtime',
            'This Orca can’t put an agent on a card yet. Update Orca, or leave out --agent.'
          )
        }
        return params
      }
    }
  })
}

async function offer({ flags, client, json }: Parameters<CommandHandler>[0]): Promise<void> {
  const callerSessionId = readInjectedAgentSessionId()
  if (!callerSessionId) {
    throw new RuntimeClientError('invalid_argument', "Run this from a bot's chat.")
  }
  const agent = agentFlag(getOptionalStringFlag(flags, 'agent'))
  const model = getPresentStringFlag(flags, 'model')
  const effort = getPresentStringFlag(flags, 'effort')
  if (model?.trim() === '' || effort?.trim() === '') {
    throw new RuntimeClientError('invalid_argument', 'Invalid launch choice')
  }
  const launch =
    model !== undefined || effort !== undefined
      ? applyBotAgentSetupEdit({ agent }, { kind: 'set', model, effort })?.launch
      : undefined
  const on = flags.has('on') ? getRequiredStringFlag(flags, 'on') : undefined
  const templateId = getOptionalStringFlag(flags, 'template')
  const template = templateId === undefined ? null : botTemplate(templateId)
  if (templateId !== undefined && !template) {
    throw new RuntimeClientError(
      'invalid_argument',
      `--template is one of: ${BOT_TEMPLATES.map((entry) => entry.id).join(', ')}`
    )
  }
  const purpose = getOptionalStringFlag(flags, 'purpose') ?? template?.line
  if (!purpose) {
    throw new RuntimeClientError(
      'invalid_argument',
      '--offer needs --purpose: what the bot is for, in one sentence.'
    )
  }
  const field = (name: 'watches' | 'does' | 'reports') =>
    getOptionalStringFlag(flags, name) ?? template?.[name]
  const worktreeSelectors = getRepeatedStringFlag(flags, 'worktree')
  if (on !== undefined && worktreeSelectors.length > 0) {
    throw new RuntimeClientError('invalid_argument', '--on cannot be combined with --worktree.')
  }
  const worktrees = await handedWorkspacesOf(client, worktreeSelectors)
  const watches = field('watches')
  const does = field('does')
  const reports = field('reports')
  const result = await createOffer(client, {
    callerSessionId,
    name:
      getOptionalStringFlag(flags, 'name') ??
      template?.name ??
      getRequiredStringFlag(flags, 'name'),
    purpose,
    ...(watches ? { watches } : {}),
    ...(does ? { does } : {}),
    ...(reports ? { reports } : {}),
    ...(template ? { templateId: template.id } : {}),
    ...(worktrees.length ? { worktrees } : {}),
    ...(agent ? { agent } : {}),
    ...(launch ? { launch } : {}),
    ...(on !== undefined ? { on } : {})
  })
  printResult(result, json, (value) => value.message)
}

async function directCreate({
  flags,
  client,
  cwd,
  json
}: Parameters<CommandHandler>[0]): Promise<void> {
  if (isAgentSessionProcessEnv(process.env)) {
    throw new RuntimeClientError(
      'invalid_argument',
      'A bot can’t create a bot. Propose one with --offer; your owner creates it from the card.'
    )
  }
  if (client.isRemote) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Run direct `orca bot create` on the host where the bot lives, or pass --offer from a bot chat.'
    )
  }
  const name = getRequiredStringFlag(flags, 'name')
  const agent = agentFlag(getOptionalStringFlag(flags, 'agent'))
  const model = getPresentStringFlag(flags, 'model')
  const effort = getPresentStringFlag(flags, 'effort')
  if (model?.trim() === '' || effort?.trim() === '') {
    throw new RuntimeClientError('invalid_argument', 'Invalid launch choice')
  }
  const launch =
    model !== undefined || effort !== undefined
      ? applyBotAgentSetupEdit({ agent }, { kind: 'set', model, effort })?.launch
      : undefined
  const skillSelectors = getRepeatedStringFlag(flags, 'skill-project')
  const skillProjects =
    skillSelectors.length > 0
      ? await resolveSkillProjectRepoIds(client, skillSelectors, cwd)
      : undefined
  const soulFile = getOptionalStringFlag(flags, 'soul-file')
  const soul = soulFile ? await readFile(resolve(cwd, soulFile), 'utf8') : undefined
  const noKickoff = flags.get('no-kickoff') === true
  const result = await callBots<{ bot: Bot }>(client, 'bots.create', {
    name,
    ...(agent ? { agent } : {}),
    ...(launch ? { launch } : {}),
    ...(skillProjects?.length ? { skillProjects } : {}),
    ...(soul !== undefined ? { soul } : {}),
    ...(noKickoff ? { noKickoff: true } : {})
  })
  printResult(
    result,
    json,
    ({ bot }) =>
      `Created bot ${bot.name} (${bot.id}) on ${bot.agent} in ~/.orca/bots/${bot.folder}.`
  )
}

export const BOT_CREATE_HANDLERS: Record<string, CommandHandler> = {
  'bot create': async (context) => {
    if (context.flags.has('offer')) {
      await offer(context)
      return
    }
    await directCreate(context)
  }
}
