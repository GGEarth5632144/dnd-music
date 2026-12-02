import { useTranslation } from 'react-i18next'
import { ChevronDown, KeyRound, LoaderCircle, LogIn, LogOut, Radio } from 'lucide-react'
import { call } from '../lib/api'
import { cx } from '../lib/format'
import { attempt, useStore } from '../lib/store'
import { Button, Menu, type MenuItem } from './ui'

export function VoiceControl({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation()
  const app = useStore((s) => s.app)!
  const { bot, voice } = app

  if (bot.status === 'no-token') {
    return (
      <Button variant="primary" icon={KeyRound} onClick={() => useStore.getState().setSetupOpen(true)}>
        {!compact && t('setup.title')}
      </Button>
    )
  }

  if (bot.status !== 'online') {
    return (
      <span className="inline-flex items-center gap-2 rounded-full bg-panel-2 px-3 py-1.5 text-xs text-muted">
        {bot.status === 'connecting' && <LoaderCircle className="size-3.5 animate-spin" />}
        {t(`bot.${bot.status}`)}
      </span>
    )
  }

  if (voice.status !== 'disconnected') {
    const busy = voice.status === 'connecting' || voice.status === 'reconnecting'
    return (
      <div className="flex items-center gap-2">
        <span
          className="inline-flex max-w-64 items-center gap-2 rounded-full bg-ok/15 px-3 py-1.5 text-xs text-ok"
          title={`${voice.guildName ?? ''} / ${voice.channelName ?? ''}`}
        >
          {busy ? <LoaderCircle className="size-3.5 animate-spin" /> : <Radio className="size-3.5" />}
          <span className="truncate">{busy ? t(`voice.${voice.status}`) : (voice.channelName ?? t('voice.connected'))}</span>
        </span>
        <Button variant="ghost" icon={LogOut} onClick={() => void attempt(call('voice.leave'))} className="px-2">
          {!compact && t('voice.leave')}
        </Button>
      </div>
    )
  }

  const channelItems: MenuItem[] = bot.guilds.flatMap((guild) =>
    guild.voiceChannels.map((channel) => ({
      label: `${guild.name} / ${channel.name}${channel.joinable && channel.speakable ? '' : ` (${t('voice.notJoinable')})`}`,
      disabled: !channel.joinable || !channel.speakable,
      onSelect: () => void attempt(call('voice.join', { guildId: guild.id, channelId: channel.id }))
    }))
  )

  return (
    <div className="flex items-center gap-1">
      <Button
        variant={bot.ownerVoice ? 'primary' : 'secondary'}
        icon={LogIn}
        title={t('voice.hintJoin')}
        onClick={() => void attempt(call('voice.joinMine'))}
      >
        {!compact && t('voice.joinMine')}
      </Button>
      <Menu
        trigger={
          <button
            type="button"
            title={t('voice.choose')}
            className={cx('inline-flex h-9 items-center rounded-lg px-2 text-muted hover:bg-panel-2 hover:text-text')}
          >
            <ChevronDown className="size-4" />
          </button>
        }
        items={
          channelItems.length > 0 ? channelItems : [{ label: t('voice.noGuilds'), disabled: true, onSelect: () => undefined }]
        }
      />
    </div>
  )
}
