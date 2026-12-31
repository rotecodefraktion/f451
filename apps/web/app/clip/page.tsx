import { cookies } from 'next/headers'
import { AccountMenu } from '../../components/account-menu'
import { ClipPanel } from '../../components/clip-panel'
import { getT } from '../../lib/i18n/server'
import { getMe } from '../../lib/session'
import { Shell } from '../shell'

/**
 * Clip page (f451#107): the web clipper extension opens it and hands a web
 * page over to the client island {@link ClipPanel}. Without a session there is
 * no redirect to the login page — the clip would be lost; the island keeps it
 * and offers to sign in in another tab. The session only decides about the
 * frame here.
 */
export default async function ClipPage() {
  const cookieHeader = (await cookies()).toString() || undefined
  const { t } = await getT()
  // An unreachable API is reported by the island, which can try again.
  const me = await getMe(cookieHeader).catch(() => null)

  const main = (
    <main className="main full doc-pad">
      <h1 className="import-title">{t('clip.pageTitle')}</h1>
      <p className="import-intro">{t('clip.intro')}</p>
      <ClipPanel />
    </main>
  )
  return me ? <Shell avatar={<AccountMenu displayName={me.displayName} />}>{main}</Shell> : main
}
