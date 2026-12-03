import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from 'cn'
import { ArrowSquareOutIcon, CheckCircleIcon, CheckIcon, SignInIcon, SpeakerHighIcon, UserPlusIcon } from '@phosphor-icons/react'
import type { BotInfo } from '@shared/types'
import { Button } from '@renderer/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@renderer/components/ui/card'
import { Field, FieldDescription, FieldError, FieldLabel } from '@renderer/components/ui/field'
import { Input } from '@renderer/components/ui/input'
import { Spinner } from '@renderer/components/ui/spinner'
import { call } from '../lib/api'
import { attempt, updateSettings, useStore } from '../lib/store'
import { useRequired } from '../lib/required'
import { VoiceControl } from '../components/VoiceControl'
import { Segmented } from './settings/controls'

const PORTAL_URL = 'https://discord.com/developers/applications'

function Steps({ labels, current }: { labels: string[]; current: number }) {
  return (
    <ol className="flex gap-2">
      {labels.map((label, i) => (
        <li key={label} className="flex flex-1 flex-col gap-2">
          <span className={cn('h-1 rounded-full transition-colors', i <= current ? 'bg-primary' : 'bg-secondary')} />
          <span className={cn('flex items-center gap-1.5 truncate text-xs', i === current ? 'font-medium text-foreground' : 'text-muted-foreground')}>
            {i < current && <CheckIcon weight="bold" className="size-3 text-primary" />}
            {label}
          </span>
        </li>
      ))}
    </ol>
  )
}

function NumberBadge({ n }: { n: number }) {
  return <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-secondary text-xs font-medium">{n}</span>
}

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
  const tokenRequired = useRequired()
  const inviteRequired = useRequired()
  const tokenShort = token.trim().length < 50

  const saveToken = async (): Promise<void> => {
    if (!tokenRequired.check(!tokenShort)) return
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
    <div className="flex h-full flex-col">
      <div className="app-drag h-12 shrink-0" />
      <div className="flex min-h-0 flex-1 items-start justify-center overflow-y-auto px-6 pb-10">
        <Card className="w-full max-w-2xl gap-0 py-0">
          <CardHeader className="gap-5 px-8 pt-8 pb-6">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1">
                <CardTitle className="text-2xl font-semibold tracking-tight">{t('setup.title')}</CardTitle>
                <CardDescription>{t('setup.subtitle')}</CardDescription>
              </div>
              <Segmented
                value={app.language}
                options={[
                  { value: 'en', label: 'EN' },
                  { value: 'th', label: 'ไทย' }
                ]}
                onChange={(language) => void updateSettings({ language })}
              />
            </div>
            <Steps labels={steps} current={step} />
          </CardHeader>

          <CardContent className="min-h-72 space-y-4 px-8 pb-6">
            {step === 0 && (
              <>
                <h2 className="text-lg font-semibold">{t('setup.step1Title')}</h2>
                <p className="text-sm text-muted-foreground">{t('setup.step1Intro')}</p>
                <ol className="space-y-3 text-sm">
                  {step1Items.map((item, i) => (
                    <li key={item} className="flex gap-3">
                      <NumberBadge n={i + 1} />
                      <span className="pt-0.5 leading-relaxed">{item}</span>
                    </li>
                  ))}
                </ol>
                <p className="text-xs text-muted-foreground">{t('setup.step1Note')}</p>
                <Button variant="secondary" onClick={() => void attempt(call('app.openExternal', { url: PORTAL_URL }))}>
                  {t('setup.openPortal')}
                  <ArrowSquareOutIcon data-icon="inline-end" />
                </Button>
              </>
            )}

            {step === 1 && (
              <>
                <h2 className="text-lg font-semibold">{t('setup.step2Title')}</h2>
                <Field data-invalid={tokenRequired.mark(tokenShort)}>
                  <FieldLabel htmlFor="bot-token">{t('setup.tokenLabel')}</FieldLabel>
                  <Input
                    id="bot-token"
                    type="password"
                    autoFocus
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={t('setup.tokenPlaceholder')}
                    value={token}
                    aria-invalid={tokenRequired.mark(tokenShort)}
                    onChange={(e) => setToken(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void saveToken()
                    }}
                  />
                  {tokenRequired.mark(tokenShort) && (
                    <FieldError>{token.trim() ? t('required.tokenShort') : t('required.token')}</FieldError>
                  )}
                  <FieldDescription>{t('setup.step2Intro')}</FieldDescription>
                </Field>
                <Button disabled={checking} onClick={() => void saveToken()}>
                  {checking && <Spinner data-icon="inline-start" />}
                  {checking ? t('setup.checking') : t('setup.check')}
                </Button>
              </>
            )}

            {step === 2 && (
              <>
                <h2 className="text-lg font-semibold">{t('setup.step3Title')}</h2>
                {bot && (
                  <p className="flex items-center gap-2 text-sm text-success">
                    <CheckCircleIcon weight="fill" className="size-4" />
                    {t('setup.botReady', { name: bot.username })}
                  </p>
                )}
                <p className="text-sm text-muted-foreground">{t('setup.step3Intro')}</p>
                <Button
                  disabled={!online}
                  onClick={() =>
                    void attempt(call('setup.getInviteUrl')).then((url) => {
                      if (url) void attempt(call('app.openExternal', { url }))
                    })
                  }
                >
                  <UserPlusIcon data-icon="inline-start" />
                  {t('setup.invite')}
                </Button>
                <p className="flex items-center gap-2 text-sm">
                  {guildCount > 0 ? (
                    <>
                      <CheckCircleIcon weight="fill" className="size-4 text-success" />
                      {t('setup.inServers', { count: guildCount })}
                    </>
                  ) : (
                    <>
                      <Spinner className={inviteRequired.mark(true) ? 'text-destructive' : 'text-muted-foreground'} />
                      <span
                        data-invalid={inviteRequired.mark(true)}
                        className={inviteRequired.mark(true) ? 'font-medium text-destructive' : 'text-muted-foreground'}
                      >
                        {inviteRequired.mark(true) ? t('required.invite') : t('setup.waitingInvite')}
                      </span>
                    </>
                  )}
                </p>
              </>
            )}

            {step === 3 && (
              <>
                <h2 className="text-lg font-semibold">{t('setup.step4Title')}</h2>
                <p className="text-sm text-muted-foreground">{t('setup.step4Intro')}</p>
                <div className="flex items-center gap-3">
                  <NumberBadge n={1} />
                  <VoiceControl />
                </div>
                <div className="flex items-center gap-3">
                  <NumberBadge n={2} />
                  <Button variant="secondary" disabled={app.voice.status !== 'connected'} onClick={() => void attempt(call('setup.testSound'))}>
                    <SpeakerHighIcon data-icon="inline-start" />
                    {t('setup.testSound')}
                  </Button>
                </div>
                <p className="text-sm text-muted-foreground">{t('setup.testHeard')}</p>
                {app.voice.status === 'disconnected' && (
                  <p className="flex items-center gap-2 text-xs text-muted-foreground">
                    <SignInIcon className="size-3.5" />
                    {t('voice.hintJoin')}
                  </p>
                )}
              </>
            )}
          </CardContent>

          <CardFooter className="justify-between border-t px-8 py-4">
            <Button variant="ghost" disabled={step === 0 || (step === 2 && !!bot)} onClick={() => setStep((s) => Math.max(0, s - 1))}>
              {t('common.back')}
            </Button>
            <div className="flex gap-2">
              {step < 3 && (
                <Button variant="ghost" data-testid="setup-skip" onClick={onDone}>
                  {t('setup.skip')}
                </Button>
              )}
              {step === 0 && <Button onClick={() => setStep(1)}>{t('common.continue')}</Button>}
              {step === 2 && (
                <Button onClick={() => inviteRequired.check(guildCount > 0) && setStep(3)}>
                  {t('common.continue')}
                </Button>
              )}
              {step === 3 && <Button onClick={onDone}>{t('setup.finish')}</Button>}
            </div>
          </CardFooter>
        </Card>
      </div>
    </div>
  )
}
