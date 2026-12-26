import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '#shared/cli/cli-argument-boundary'

export const BOT_GROUP_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['bot', 'group', 'list'],
    summary: 'List bot groups on this host, their reply mode, revision, and members',
    usage: 'orca bot group list [--json]',
    allowedFlags: [...GLOBAL_FLAGS]
  },
  {
    path: ['bot', 'group', 'show'],
    summary: 'Show a bot group, its member seat session ids, reply mode, and threads',
    usage: 'orca bot group show <group> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group'],
    positionalArgs: ['group']
  },
  {
    path: ['bot', 'group', 'create'],
    summary: 'Create a new bot group from the local owner CLI',
    usage:
      'orca bot group create --name <name> --member <bot>... [--reply-mode mentions|all|bot:<bot>] [--instructions <text> | --instructions-file <path>] [--open-tab] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'name',
      'member',
      'reply-mode',
      'instructions',
      'instructions-file',
      'open-tab'
    ],
    repeatableFlags: ['member'],
    booleanFlags: ['open-tab'],
    notes: [
      'Repeat --member to add multiple local bots by name or id.',
      '--reply-mode defaults to bot:<first member>; pass mentions so only @mentioned bots reply.',
      '--instructions or --instructions-file sets group-level shared instructions injected into every member turn.'
    ]
  },
  {
    path: ['bot', 'group', 'edit'],
    summary: 'Rename a bot group, change its reply mode, or update shared instructions',
    usage:
      'orca bot group edit --group <group> [--name <name>] [--reply-mode mentions|all|bot:<bot>] [--instructions <text> | --instructions-file <path> | --clear-instructions] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'group',
      'name',
      'reply-mode',
      'instructions',
      'instructions-file',
      'clear-instructions'
    ],
    booleanFlags: ['clear-instructions'],
    positionalArgs: ['group']
  },
  {
    path: ['bot', 'group', 'add-member'],
    summary: 'Add one or more bots to a bot group',
    usage: 'orca bot group add-member --group <group> --member <bot>... [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'member'],
    positionalArgs: ['group'],
    repeatableFlags: ['member']
  },
  {
    path: ['bot', 'group', 'rm-member'],
    summary: 'Remove one or more bots from a bot group',
    usage: 'orca bot group rm-member --group <group> --member <bot>... [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'member'],
    positionalArgs: ['group'],
    repeatableFlags: ['member']
  },
  {
    path: ['bot', 'group', 'delete'],
    summary: 'Delete a bot group and close its member room sessions',
    usage: 'orca bot group delete <group> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group'],
    positionalArgs: ['group']
  },
  {
    path: ['bot', 'group', 'read'],
    summary: 'Read recent messages and bot replies in a bot group room',
    usage: 'orca bot group read --group <group> [--thread <id>] [--before <sequence>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'thread', 'before'],
    positionalArgs: ['group']
  },
  {
    path: ['bot', 'group', 'send'],
    summary: 'Post a message to a bot group room as the human owner',
    usage:
      'orca bot group send --group <group> (--text <text> | --text-file <path|->) [--thread <id>] [--follow-ups steer|queue] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'group', 'text', 'text-file', 'thread', 'follow-ups'],
    positionalArgs: ['group']
  }
]
