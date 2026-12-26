// `bots.create`: the owner's New bot, in Orca (desktop or phone). A bot only proposes one
// (`bots.createOffer`); creating from its card records the new bot against that card.
import type { Bot } from '../../../../shared/bot-types'
import { BotCreate } from '../../../../shared/rpc-contract/bots-params'
import { botFirstKickoff } from '../../../../shared/bots/create/bot-import'
import { botMadeForWorkspacesKickoff } from '../../../../shared/bots/workspaces/bot-made-for-workspaces'
import { runtimeBotChats } from '../../../bots/chats/bot-chat-session'
import { relinkBotSkills } from '../../../bots/skills/bot-skill-projects'
import {
  getBotProjectDisabledSkills,
  mergeBotEffectiveSkillRepoIds
} from '../../../bots/workspaces/bot-project-runtime-env'
import { isLocalOwnerCliCaller } from '../callers/rpc-caller-identity'
import { ownerOnly } from './bots-caller-gates'
import { createBotFromShare } from '../../../bots/sharing/bot-share-create'
import {
  botTemplateCreation,
  createBotFromTemplate
} from '../../../bots/create/bot-template-create'
import { botShareCreateDeps } from './bots-share-create-deps'
import { defineMethod, InvalidArgumentError } from '../core'

export const BOT_CREATE_METHOD = defineMethod({
  name: 'bots.create',
  permission: 'workspace',
  share: 'not-shared',
  params: BotCreate,
  handler: async (
    { handOff, takingOver, noKickoff, fromOffer, fromShare, fromTemplate, ...params },
    context
  ) => {
    const { runtime } = context
    runtime.bots.assertEnabled()
    // Direct local owner CLI may create a bot; offer/share acceptance and bot callers stay desktop/phone ownerOnly.
    const directLocalOwner = isLocalOwnerCliCaller(context.caller) && !fromOffer && !fromShare
    if (!directLocalOwner) {
      ownerOnly(
        context,
        'A bot can’t create a bot. Propose one with `orca bot create --offer`; your owner creates it from the card.'
      )
    }
    let bot: Bot
    if (fromShare) {
      bot = await createBotFromShare(botShareCreateDeps(runtime), { ...params, fromShare })
    } else if (fromOffer) {
      if (!runtime.bots.list().some((entry) => entry.id === fromOffer.botId)) {
        throw new InvalidArgumentError('The bot that proposed this bot is gone.')
      }
      // A template offer is still made once per card, its package installed in that same step.
      const template = fromTemplate
        ? botTemplateCreation(botShareCreateDeps(runtime), { ...params, fromTemplate })
        : null
      const made = await runtime.bots.createFromOffer(
        { ...(template?.params ?? params), fromOffer },
        template?.origin,
        template?.finish
      )
      if (made.existing) {
        // Already created from this card (another window, or Create and Edit at once): that bot,
        // with no second first turn.
        if (!made.bot) {
          throw new InvalidArgumentError('A bot was already created from that card, then deleted.')
        }
        return { bot: made.bot }
      }
      bot = made.bot!
    } else if (fromTemplate) {
      bot = await createBotFromTemplate(botShareCreateDeps(runtime), { ...params, fromTemplate })
    } else {
      bot = await runtime.bots.create(params)
    }
    if (bot.skillProjects?.length) {
      const repos = runtime.listRepos()
      const projectStore = {
        getRepo: (repoId: string) => repos.find((entry) => entry.id === repoId),
        getProjects: () => runtime.listProjects(),
        getProjectHostSetups: () => runtime.listVisibleProjectHostSetups()
      }
      const effectiveSkillProjects = mergeBotEffectiveSkillRepoIds(bot, projectStore)
      const disabledSkills = getBotProjectDisabledSkills(bot, projectStore)
      await relinkBotSkills(
        { ...bot, skillProjects: effectiveSkillProjects },
        repos,
        disabledSkills
      )
    }
    if (bot.projectId) {
      runtime.notifyMcpServersChanged?.()
    }
    // Made in Hand to bot or scripted without kickoff: skip the automatic first greeting turn.
    if (takingOver || noKickoff) {
      return { bot }
    }
    // The bot speaks first: its first-run rules turn this into a greeting. Made for workspaces, it then
    // offers to take them over; made from another app's bot, its first turn brings that bot over; made
    // from a link, it says whose; made from a template, it says which.
    const first = runtimeBotChats(runtime).sendToChat(
      bot.id,
      'owner',
      handOff ? botMadeForWorkspacesKickoff(handOff) : botFirstKickoff(bot),
      'bot-created'
    )
    first.catch((error: unknown) => console.warn('[bots] first-run kickoff failed:', error))
    return { bot }
  }
})
