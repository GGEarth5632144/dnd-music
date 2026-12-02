import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { CaretDownIcon, KeyIcon, SignInIcon, SignOutIcon, SpeakerHighIcon } from '@phosphor-icons/react'
import { Badge } from '@renderer/components/ui/badge'
import { Button } from '@renderer/components/ui/button'
import { ButtonGroup } from '@renderer/components/ui/button-group'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@renderer/components/ui/dropdown-menu'
import { Spinner } from '@renderer/components/ui/spinner'
import { Tooltip, TooltipContent, TooltipTrigger } from '@renderer/components/ui/tooltip'
import { call } from '../lib/api'
import { attempt, useStore } from '../lib/store'
import { IconButton } from './common'

/** Discord voice status and the join / leave controls. `compact` shows icons only. */
export function VoiceControl({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation()
  const { bot, voice } = useStore((s) => s.app!)

  if (bot.status === 'no-token') {
    return (
      <Button size="sm" onClick={() => useStore.getState().setSetupOpen(true)}>
        <KeyIcon data-icon="inline-start" />
        {compact ? null : t('setup.title')}
      </Button>
    )
  }

  if (bot.status !== 'online') {
    return (
      <Badge variant="secondary" className="h-7 gap-1.5 px-3 text-muted-foreground">
        {bot.status === 'connecting' && <Spinner className="size-3.5" />}
        {t(`bot.${bot.status}`)}
      </Badge>
    )
  }

  if (voice.status !== 'disconnected') {
    const busy = voice.status === 'connecting' || voice.status === 'reconnecting'
    return (
      <div className="flex min-w-0 items-center gap-1">
        <Tooltip>
          <TooltipTrigger asChild>
            <Badge className="h-7 max-w-56 min-w-0 gap-1.5 bg-success/15 px-3 text-success">
              {busy ? <Spinner className="size-3.5" /> : <SpeakerHighIcon weight="fill" />}
              <span className="truncate">{busy ? t(`voice.${voice.status}`) : (voice.channelName ?? t('voice.connected'))}</span>
            </Badge>
          </TooltipTrigger>
          <TooltipContent>{`${voice.guildName ?? ''} / ${voice.channelName ?? ''}`}</TooltipContent>
        </Tooltip>
        <IconButton icon={SignOutIcon} size="icon-sm" label={t('voice.leave')} onClick={() => void attempt(call('voice.leave'))} />
      </div>
    )
  }

  const guilds = bot.guilds.filter((guild) => guild.voiceChannels.length > 0)
  return (
    <ButtonGroup>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="sm" variant={bot.ownerVoice ? 'default' : 'secondary'} onClick={() => void attempt(call('voice.joinMine'))}>
            <SignInIcon data-icon="inline-start" />
            {compact ? null : t('voice.joinMine')}
          </Button>
        </TooltipTrigger>
        <TooltipContent className="max-w-64">{t('voice.hintJoin')}</TooltipContent>
      </Tooltip>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon-sm" variant={bot.ownerVoice ? 'default' : 'secondary'} aria-label={t('voice.choose')}>
            <CaretDownIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-h-96 w-72">
          {guilds.length === 0 ? (
            <DropdownMenuItem disabled>{t('voice.noGuilds')}</DropdownMenuItem>
          ) : (
            guilds.map((guild, index) => (
              <Fragment key={guild.id}>
                {index > 0 && <DropdownMenuSeparator />}
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{guild.name}</DropdownMenuLabel>
                  {guild.voiceChannels.map((channel) => {
                    const ok = channel.joinable && channel.speakable
                    return (
                      <DropdownMenuItem
                        key={channel.id}
                        disabled={!ok}
                        onSelect={() => void attempt(call('voice.join', { guildId: guild.id, channelId: channel.id }))}
                      >
                        <SpeakerHighIcon />
                        <span className="truncate">{channel.name}</span>
                        {!ok && <span className="ml-auto text-xs text-muted-foreground">{t('voice.notJoinable')}</span>}
                      </DropdownMenuItem>
                    )
                  })}
                </DropdownMenuGroup>
              </Fragment>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </ButtonGroup>
  )
}
