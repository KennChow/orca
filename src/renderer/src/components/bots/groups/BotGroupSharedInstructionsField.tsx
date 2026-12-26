import { useTranslate } from '@/i18n/use-translate'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { BOT_GROUP_SHARED_INSTRUCTIONS_MAX_LENGTH } from '#shared/bots/groups/bot-group-record-schema'

export function BotGroupSharedInstructionsField({
  value,
  disabled,
  compact,
  onChange
}: {
  value: string
  disabled: boolean
  compact: boolean
  onChange: (value: string) => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className={compact ? 'grid shrink-0 gap-1.5' : 'grid gap-1.5'}>
      <Label htmlFor="bot-group-shared-instructions">
        {t('bots.groups.sharedInstructions', 'Shared instructions')}
      </Label>
      <Textarea
        id="bot-group-shared-instructions"
        rows={compact ? 2 : 3}
        className="max-h-40 resize-y"
        disabled={disabled}
        maxLength={BOT_GROUP_SHARED_INSTRUCTIONS_MAX_LENGTH}
        value={value}
        placeholder={t(
          'bots.groups.sharedInstructionsPlaceholder',
          'Optional instructions injected into every bot turn in this group'
        )}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  )
}
