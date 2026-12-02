import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, ExternalLink, LoaderCircle, LogIn, UserPlus, Volume2 } from 'lucide-react'
import type { BotInfo } from '@shared/types'
import { call } from '../lib/api'
import { cx } from '../lib/format'
import { attempt, updateSettings, useStore } from '../lib/store'
import { Button, Field, inputClass } from '../components/ui'
import { VoiceControl } from '../components/VoiceControl'

const PORTAL_URL = 'https://discord.com/developers/applications'

export function Setup({ onDone }: { onDone: () => void }) {
  const { t } = useTranslation()
  const app = useStore((s) => s.app)!
  const [step, setStep] = useState(app.bot.status === 'no-token' ? 0 : 2)
  const [token, setToken] = useState('')
  const [checking, setChecking] = useState(false)
  const [bot, setBot] = useState<BotInfo | null>(app.bot.info)
  const steps = t('setup.steps', { returnObjects: true }) as unknown as string[]
  const step1Items = t('setup.step1Items', { returnObjects: true }) as unknown as string[]
  const guildCount = app.bot.guilds.length
  const online = app.bot.status === 'online'

  const saveToken = async (): Promise<void> => {
    setChecking(true)
    const info = await attempt(call('setup.saveToken', { token }))
    setChecking(false)
    if (info) {
      setBot(info)
      setToken('')
      setStep(2)
    }
  }

  return (
    <div className="flex h-full items-center justify-center overflow-y-auto p-6">
      <div className="w-full max-w-2xl rounded-2xl border border-line bg-panel shadow-2xl">
        <div className="border-b border-line px-8 pt-7 pb-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold">{t('setup.title')}</h1>
              <p className="text-sm text-muted">{t('setup.subtitle')}</p>
            </div>
            <div className="flex overflow-hidden rounded-lg border border-line text-xs">
              {(['th', 'en'] as const).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => void updateSettings({ language: lang })}
                  className={cx('px-3 py-1.5', app.language === lang ? 'bg-gold text-ink' : 'text-muted hover:text-text')}
                >
                  {lang === 'th' ? 'ไทย' : 'EN'}
                </button>
              ))}
            </div>
          </div>
          <ol className="mt-5 flex gap-2">
            {steps.map((label, i) => (
              <li key={label} className="flex flex-1 items-center gap-2 text-xs">
                <span
                  className={cx(
                    'flex size-6 shrink-0 items-center justify-center rounded-full font-semibold',
                    i < step ? 'bg-ok text-ink' : i === step ? 'bg-gold text-ink' : 'bg-panel-2 text-muted'
                  )}
                >
                  {i < step ? <Check className="size-3.5" /> : i + 1}
                </span>
                <span className={cx('truncate', i === step ? 'text-text' : 'text-muted')}>{label}</span>
              </li>
            ))}
          </ol>
        </div>

        <div className="min-h-72 space-y-4 px-8 py-6">
          {step === 0 && (
            <>
              <h2 className="text-lg font-semibold">{t('setup.step1Title')}</h2>
              <p className="text-sm text-muted">{t('setup.step1Intro')}</p>
              <ol className="list-decimal space-y-2 pl-5 text-sm">
                {step1Items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ol>
              <p className="text-xs text-muted">{t('setup.step1Note')}</p>
              <Button icon={ExternalLink} onClick={() => void attempt(call('app.openExternal', { url: PORTAL_URL }))}>
                {t('setup.openPortal')}
              </Button>
            </>
          )}

          {step === 1 && (
            <>
              <h2 className="text-lg font-semibold">{t('setup.step2Title')}</h2>
              <p className="text-sm text-muted">{t('setup.step2Intro')}</p>
              <Field label={t('setup.tokenLabel')}>
                <input
                  type="password"
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  className={inputClass}
                  placeholder={t('setup.tokenPlaceholder')}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && token.trim().length >= 50) void saveToken()
                  }}
                />
              </Field>
              <Button variant="primary" disabled={token.trim().length < 50 || checking} onClick={() => void saveToken()}>
                {checking && <LoaderCircle className="size-4 animate-spin" />}
                {checking ? t('setup.checking') : t('setup.check')}
              </Button>
            </>
          )}

          {step === 2 && (
            <>
              <h2 className="text-lg font-semibold">{t('setup.step3Title')}</h2>
              {bot && (
                <p className="flex items-center gap-2 text-sm text-ok">
                  <Check className="size-4" />
                  {t('setup.botReady', { name: bot.username })}
                </p>
              )}
              <p className="text-sm text-muted">{t('setup.step3Intro')}</p>
              <Button
                variant="primary"
                icon={UserPlus}
                disabled={!online}
                onClick={() =>
                  void attempt(call('setup.getInviteUrl')).then((url) => {
                    if (url) void attempt(call('app.openExternal', { url }))
                  })
                }
              >
                {t('setup.invite')}
              </Button>
              <p className="flex items-center gap-2 text-sm">
                {guildCount > 0 ? (
                  <>
                    <Check className="size-4 text-ok" />
                    {t('setup.inServers', { count: guildCount })}
                  </>
                ) : (
                  <>
                    <LoaderCircle className="size-4 animate-spin text-muted" />
                    <span className="text-muted">{t('setup.waitingInvite')}</span>
                  </>
                )}
              </p>
            </>
          )}

          {step === 3 && (
            <>
              <h2 className="text-lg font-semibold">{t('setup.step4Title')}</h2>
              <p className="text-sm text-muted">{t('setup.step4Intro')}</p>
              <div className="flex items-center gap-3">
                <span className="flex size-6 items-center justify-center rounded-full bg-panel-2 text-xs">1</span>
                <VoiceControl />
              </div>
              <div className="flex items-center gap-3">
                <span className="flex size-6 items-center justify-center rounded-full bg-panel-2 text-xs">2</span>
                <Button
                  icon={Volume2}
                  disabled={app.voice.status !== 'connected'}
                  onClick={() => void attempt(call('setup.testSound'))}
                >
                  {t('setup.testSound')}
                </Button>
              </div>
              <p className="text-sm text-muted">{t('setup.testHeard')}</p>
              {app.voice.status === 'disconnected' && (
                <p className="flex items-center gap-2 text-xs text-muted">
                  <LogIn className="size-3.5" />
                  {t('voice.hintJoin')}
                </p>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-line px-8 py-4">
          <Button variant="ghost" disabled={step === 0 || (step === 2 && !!bot)} onClick={() => setStep((s) => Math.max(0, s - 1))}>
            {t('common.back')}
          </Button>
          <div className="flex gap-2">
            {step < 3 && (
              <Button variant="ghost" data-testid="setup-skip" onClick={onDone}>
                {t('setup.skip')}
              </Button>
            )}
            {step === 0 && (
              <Button variant="primary" onClick={() => setStep(1)}>
                {t('common.continue')}
              </Button>
            )}
            {step === 2 && (
              <Button variant="primary" disabled={guildCount === 0} onClick={() => setStep(3)}>
                {t('common.continue')}
              </Button>
            )}
            {step === 3 && (
              <Button variant="primary" onClick={onDone}>
                {t('setup.finish')}
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
