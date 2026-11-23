import { useEffect, useState } from 'react'
import { adminApi } from '../../lib/api.js'
import {
  Card, Field, TextInput, TextArea, Toggle, Banner, Select,
  PageHeader, SegmentedControl, SaveBar,
} from '../ui.jsx'
import { TONES } from '../../lib/christmas.js'

const SECTIONS = [
  { value: 'publish', label: 'Publish' },
  { value: 'home', label: 'Home' },
  { value: 'brand', label: 'Brand' },
  { value: 'services', label: 'Services' },
  { value: 'events', label: 'Events' },
  { value: 'contact', label: 'Contact' },
  { value: 'store', label: 'AS Store' },
  { value: 'app', label: 'Mobile app' },
  { value: 'christmas', label: 'Christmas' },
]

// The shop's calendar — the one the API judges the Christmas dates by.
const beirutToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Beirut', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
const fmtDay = (d) =>
  d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''
function christmasStatus(c) {
  if (!c?.enabled) return { kind: 'info', text: 'Off — the site is dressed as usual.' }
  const today = beirutToday()
  if (c.start && today < c.start) return { kind: 'info', text: `Scheduled — starts ${fmtDay(c.start)}.` }
  if (c.end && today > c.end) return { kind: 'info', text: `The season ended on ${fmtDay(c.end)}.` }
  return { kind: 'success', text: c.end ? `Live now, until ${fmtDay(c.end)}.` : 'Live now, until switched off.' }
}

const empty = {
  brandName: '', legalName: '', tagline: '', logoUrl: '', logoSize: 48, logoSizeDesktop: 72, faviconUrl: '',
  bannerHeight: 6,
  servicesHeading: '', servicesSubheading: '',
  eventsHeading: '', eventsIntro: '',
  contactHeading: '', contactSubheading: '',
  contactEmail: '', contactWhatsapp: '', contactInstagram: '', contactInstagramHandle: '',
  whatsappNumber: '', ticketingWhatsappNumber: '', bookingFee: 1,
  storeTitle: '', storeEyebrow: '', storeDescription: '', storeUrl: '',
  ticketingUrl: '',
  appStoreUrl: '', playStoreUrl: '',
  // The API sends the whole shape with defaults filled in; null = an API that
  // predates it, and saving null leaves the column alone.
  christmas: null,
  published: false,
}

export default function SettingsEditor() {
  const [form, setForm] = useState(empty)
  const [logoFile, setLogoFile] = useState(null)
  const [faviconFile, setFaviconFile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState(null)
  const [section, setSection] = useState('publish')

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  async function load() {
    setLoading(true)
    try {
      const s = await adminApi.getSettings()
      if (s) {
        setForm({
          brandName: s.brandName || '', legalName: s.legalName || '', tagline: s.tagline || '',
          logoUrl: s.logoUrl || '', logoSize: s.logoSize || 48, logoSizeDesktop: s.logoSizeDesktop || 72,
          faviconUrl: s.faviconUrl || '',
          bannerHeight: s.bannerHeight || 6,
          servicesHeading: s.servicesHeading || '', servicesSubheading: s.servicesSubheading || '',
          eventsHeading: s.eventsHeading || '', eventsIntro: s.eventsIntro || '',
          contactHeading: s.contactHeading || '', contactSubheading: s.contactSubheading || '',
          contactEmail: s.contactEmail || '', contactWhatsapp: s.contactWhatsapp || '',
          contactInstagram: s.contactInstagram || '', contactInstagramHandle: s.contactInstagramHandle || '',
          whatsappNumber: s.whatsappNumber || '',
          ticketingWhatsappNumber: s.ticketingWhatsappNumber || '',
          bookingFee: s.bookingFee ?? 1,
          storeTitle: s.storeTitle || '', storeEyebrow: s.storeEyebrow || '',
          storeDescription: s.storeDescription || '', storeUrl: s.storeUrl || '',
          ticketingUrl: s.ticketingUrl || '',
          appStoreUrl: s.appStoreUrl || '', playStoreUrl: s.playStoreUrl || '',
          christmas: s.christmas || null,
          published: Boolean(s.published),
        })
      }
    } catch {
      setMsg({ kind: 'error', text: 'Could not load settings. Is the API running?' })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  async function handleSave(e) {
    e.preventDefault()
    setSaving(true)
    setMsg(null)
    try {
      let logoUrl = form.logoUrl
      if (logoFile) {
        const up = await adminApi.upload(logoFile)
        logoUrl = up.url
      }
      let faviconUrl = form.faviconUrl
      if (faviconFile) {
        const up = await adminApi.upload(faviconFile)
        faviconUrl = up.url
      }
      const payload = {
        ...form,
        logoUrl,
        faviconUrl,
      }
      const saved = await adminApi.saveSettings(payload)
      setForm((f) => ({ ...f, logoUrl: saved.logoUrl || logoUrl, faviconUrl: saved.faviconUrl || faviconUrl }))
      setLogoFile(null)
      setFaviconFile(null)
      setMsg({ kind: 'success', text: 'Saved. Changes are live on the site.' })
    } catch (err) {
      setMsg({ kind: 'error', text: 'Save failed: ' + (err?.message || 'unknown error') })
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <Banner kind="info">Loading…</Banner>

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <PageHeader
        title="Site Settings"
        description="Manage the public content of the website. Changes go live as soon as you save."
      />

      <SegmentedControl value={section} onChange={setSection} options={SECTIONS} className="w-full" />

      {msg && <Banner kind={msg.kind}>{msg.text}</Banner>}

      {section === 'publish' && (
      <Card title="Publish">
        <Toggle
          checked={form.published}
          onChange={(v) => setForm((f) => ({ ...f, published: v }))}
          label={form.published ? 'Website is published' : 'Website is hidden (Coming Soon)'}
          description="When off, visitors see the Coming Soon page. Turn on to make the full site public."
        />
      </Card>
      )}

      {section === 'home' && (
      <Card title="Homepage banners">
        <Field
          label="Banner height"
          hint="Sets the height of all three homepage strips (the story, the events banner, and What We Do). Drag right for taller banners."
        >
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold text-as-charcoal/45">Short</span>
            <input
              type="range"
              min="4"
              max="10"
              step="0.5"
              value={Number(form.bannerHeight) || 6}
              onChange={set('bannerHeight')}
              className="w-56 accent-as-red"
              aria-label="Banner height"
            />
            <span className="text-xs font-semibold text-as-charcoal/45">Tall</span>
            <TextInput type="number" min="4" max="10" step="0.5" value={form.bannerHeight} onChange={set('bannerHeight')} className="max-w-[90px]" />
          </div>
          <div className="mt-3 overflow-hidden rounded-lg border border-black/10 bg-as-charcoal/[0.03]">
            <div className="w-full bg-as-charcoal/70" style={{ aspectRatio: `16 / ${Number(form.bannerHeight) || 6}` }} />
          </div>
          <p className="mt-1.5 text-xs text-as-charcoal/50">Preview of one strip at the current height.</p>
        </Field>
      </Card>
      )}

      {section === 'brand' && (
      <Card title="Brand">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Brand name"><TextInput value={form.brandName} onChange={set('brandName')} /></Field>
          <Field label="Legal name"><TextInput value={form.legalName} onChange={set('legalName')} /></Field>
        </div>
        <div className="mt-4">
          <Field label="Tagline"><TextInput value={form.tagline} onChange={set('tagline')} /></Field>
        </div>
        <div className="mt-4">
          <Field label="Logo" hint="PNG or JPG. Leave empty to keep the current logo.">
            <div className="flex items-center gap-4">
              {(logoFile || form.logoUrl) && (
                <img
                  src={logoFile ? URL.createObjectURL(logoFile) : form.logoUrl}
                  alt="Logo preview"
                  className="w-auto rounded border border-black/5 bg-white p-1"
                  style={{ height: `${Number(form.logoSize) || 48}px` }}
                />
              )}
              <input type="file" accept="image/*" onChange={(e) => setLogoFile(e.target.files?.[0] || null)} className="text-sm" />
            </div>
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Mobile logo size" hint="Height of the logo in the top navigation bar on phones (preview above updates as you drag).">
            <div className="flex items-center gap-3">
              <input
                type="range"
                min="32"
                max="80"
                step="1"
                value={Number(form.logoSize) || 48}
                onChange={set('logoSize')}
                className="w-48 accent-as-red"
                aria-label="Mobile logo size"
              />
              <TextInput type="number" min="32" max="80" value={form.logoSize} onChange={set('logoSize')} className="max-w-[90px]" />
              <span className="text-sm text-as-charcoal/55">px</span>
            </div>
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Desktop logo size" hint="Height of the logo in the top navigation bar on computers (tablets and up). Set larger than mobile for a bigger logo on PC.">
            <div className="flex items-center gap-3">
              <input
                type="range"
                min="40"
                max="120"
                step="1"
                value={Number(form.logoSizeDesktop) || 72}
                onChange={set('logoSizeDesktop')}
                className="w-48 accent-as-red"
                aria-label="Desktop logo size"
              />
              <TextInput type="number" min="40" max="120" value={form.logoSizeDesktop} onChange={set('logoSizeDesktop')} className="max-w-[90px]" />
              <span className="text-sm text-as-charcoal/55">px</span>
            </div>
          </Field>
        </div>
        <div className="mt-4">
          <Field label="Tab icon (favicon)" hint="The small icon shown in the browser tab. A square PNG works best. Leave empty to keep the current one.">
            <div className="flex items-center gap-4">
              {(faviconFile || form.faviconUrl) && (
                <img
                  src={faviconFile ? URL.createObjectURL(faviconFile) : form.faviconUrl}
                  alt="Favicon preview"
                  className="h-10 w-10 rounded border border-black/5 bg-white object-contain p-1"
                />
              )}
              <input type="file" accept="image/*" onChange={(e) => setFaviconFile(e.target.files?.[0] || null)} className="text-sm" />
            </div>
          </Field>
        </div>
      </Card>
      )}

      {section === 'services' && (
      <Card title="Services section">
        <div className="space-y-4">
          <Field label="Heading"><TextInput value={form.servicesHeading} onChange={set('servicesHeading')} placeholder="What We Do" /></Field>
          <Field label="Subheading"><TextArea value={form.servicesSubheading} onChange={set('servicesSubheading')} /></Field>
        </div>
      </Card>
      )}

      {section === 'events' && (
      <Card title="Events section">
        <div className="space-y-4">
          <Field label="Heading"><TextInput value={form.eventsHeading} onChange={set('eventsHeading')} placeholder="Upcoming Events" /></Field>
          <Field label="Intro" hint="Shown under the heading on the events page.">
            <TextArea value={form.eventsIntro} onChange={set('eventsIntro')} />
          </Field>
          <Field
            label="Ticketing platform URL"
            hint="Leave empty to keep events on this site. Fill it in and every events link — the nav, the footer, the banner, the category tiles, the event cards — points at the platform instead. No other change needed."
          >
            <TextInput value={form.ticketingUrl} onChange={set('ticketingUrl')} placeholder="https://ticketing.as.com.lb" />
          </Field>
          <Field
            label="Reservations WhatsApp number"
            hint="International format, digits only (e.g. 96176123923). The ticketing platform's Reserve buttons and seat requests, and the app's events, open a WhatsApp chat to this number pre-filled with the event. Leave empty to use the company WhatsApp number (Contact)."
          >
            <TextInput value={form.ticketingWhatsappNumber} onChange={set('ticketingWhatsappNumber')} placeholder="96176123923" />
          </Field>
          <Field
            label="Online booking fee, per ticket ($)"
            hint="Added to every booking made on the ticketing platform for an event AS Company hosts — this much per ticket, shown as “Fees” before booking and on the booking, the emails and the total paid. Walk-in sales at the counter and free tickets pay none; events priced in LBP have none. 0 = no fee."
          >
            <TextInput type="number" min="0" step="0.01" value={form.bookingFee} onChange={set('bookingFee')} />
          </Field>
        </div>
      </Card>
      )}

      {section === 'contact' && (
      <Card title="Contact">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Heading"><TextInput value={form.contactHeading} onChange={set('contactHeading')} placeholder="Get in touch" /></Field>
          <Field label="Subheading"><TextInput value={form.contactSubheading} onChange={set('contactSubheading')} /></Field>
          <Field label="Email"><TextInput type="email" value={form.contactEmail} onChange={set('contactEmail')} /></Field>
          <Field label="WhatsApp link"><TextInput value={form.contactWhatsapp} onChange={set('contactWhatsapp')} /></Field>
          <Field
            label="Company WhatsApp number"
            hint="International format, digits only (e.g. 9613123456). The Contact page, the FAQ and search engines show this number. Event reservations use it too unless a reservations number is set under Events; with neither, they open the ticket link."
          >
            <TextInput value={form.whatsappNumber} onChange={set('whatsappNumber')} placeholder="9613123456" />
          </Field>
          <Field label="Instagram link"><TextInput value={form.contactInstagram} onChange={set('contactInstagram')} /></Field>
          <Field label="Instagram handle"><TextInput value={form.contactInstagramHandle} onChange={set('contactInstagramHandle')} /></Field>
        </div>
      </Card>
      )}

      {section === 'store' && (
      <Card title="AS Store callout">
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Title"><TextInput value={form.storeTitle} onChange={set('storeTitle')} /></Field>
            <Field label="Eyebrow"><TextInput value={form.storeEyebrow} onChange={set('storeEyebrow')} /></Field>
          </div>
          <Field label="Description"><TextArea value={form.storeDescription} onChange={set('storeDescription')} /></Field>
          <Field label="Store URL" hint="Leave empty to show the button as “Coming soon”.">
            <TextInput value={form.storeUrl} onChange={set('storeUrl')} placeholder="https://store.yourdomain.com" />
          </Field>
        </div>
      </Card>
      )}

      {section === 'app' && (
      <Card title="Mobile app">
        <div className="space-y-4">
          <Field
            label="App Store link"
            hint="The app's App Store listing. Shown as a “Download on the App Store” badge in the footer and on the Contact page, and in the FAQ. Leave empty to hide it."
          >
            <TextInput value={form.appStoreUrl} onChange={set('appStoreUrl')} placeholder="https://apps.apple.com/lb/app/as-company/id6813355139" />
          </Field>
          <Field
            label="Google Play link"
            hint="The app's Google Play listing, shown the same way as a “Get it on Google Play” badge. Leave empty to hide it."
          >
            <TextInput value={form.playStoreUrl} onChange={set('playStoreUrl')} placeholder="https://play.google.com/store/apps/details?id=lb.com.as.company" />
          </Field>
        </div>
      </Card>
      )}

      {section === 'christmas' && <ChristmasCard value={form.christmas} onChange={(v) => setForm((f) => ({ ...f, christmas: v }))} />}

      <SaveBar saving={saving} message="Edits across all tabs are saved together." />
    </form>
  )
}

// Site Settings -> Christmas. The API validates and fills in defaults
// (server/src/christmas.js); this only presents the fields.
function ChristmasCard({ value, onChange }) {
  if (!value) {
    return (
      <Card title="Christmas">
        <Banner kind="info">The API on the server predates Christmas — deploy it to edit the season here.</Banner>
      </Card>
    )
  }
  const c = value
  const set = (k) => (e) => onChange({ ...c, [k]: e.target.value })
  const flag = (k) => (v) => onChange({ ...c, [k]: v })
  const greet = (k) => (e) => onChange({ ...c, greeting: { ...c.greeting, [k]: e.target.value } })
  const status = christmasStatus(c)

  return (
    <Card title="Christmas">
      <div className="space-y-4">
        <Banner kind={status.kind}>{status.text}</Banner>
        <Toggle
          checked={c.enabled}
          onChange={flag('enabled')}
          label={c.enabled ? 'Christmas is on' : 'Christmas is off'}
          description="Lights under the menu, snow in What We Do, the AS Store panel wrapped like a present, a label on the events panel, a festive search box and a greeting above the footer. Switches itself on and off on the dates below (Beirut time). The AS Store has its own switch in its admin."
        />
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="From" hint="Blank = as soon as it is on.">
            <TextInput type="date" value={c.start || ''} onChange={set('start')} />
          </Field>
          <Field label="Until (inclusive)" hint="Blank = until switched off.">
            <TextInput type="date" value={c.end || ''} onChange={set('end')} />
          </Field>
          <Field label="Colour" hint="Behind the greeting and the events label.">
            <div className="flex items-center gap-2">
              <span className="h-10 w-10 shrink-0 rounded-lg ring-1 ring-black/10" style={{ background: TONES[c.tone] || TONES.evergreen }} />
              <Select value={c.tone} onChange={set('tone')}>
                <option value="evergreen">Evergreen (recommended)</option>
                <option value="red">Deep red</option>
                <option value="dark">Dark</option>
              </Select>
            </div>
          </Field>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Toggle checked={c.lights} onChange={flag('lights')} label="String lights" description="Hanging under the menu bar, on every page." />
          <Toggle checked={c.snow} onChange={flag('snow')} label="Falling snow" description="In the What We Do panel and the popup." />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Search box prompt">
            <TextInput value={c.searchPlaceholder} onChange={set('searchPlaceholder')} placeholder="Search for a Christmas gift…" />
          </Field>
          <Field label="AS Store panel ribbon">
            <TextInput value={c.storeLabel} onChange={set('storeLabel')} placeholder="Christmas gift picks" />
          </Field>
          <Field label="Events panel label" hint="Hidden on phones, where the strip is too short.">
            <TextInput value={c.eventsLabel} onChange={set('eventsLabel')} placeholder="Christmas & New Year shows" />
          </Field>
        </div>
        <Toggle
          checked={c.greeting?.enabled}
          onChange={(v) => onChange({ ...c, greeting: { ...c.greeting, enabled: v } })}
          label="Greeting above the footer"
          description="A band in the season's colour with the AS bauble."
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Greeting">
            <TextInput value={c.greeting?.heading || ''} onChange={greet('heading')} placeholder="Season’s greetings from AS Company" />
          </Field>
          <Field label="Line under it">
            <TextArea value={c.greeting?.body || ''} onChange={greet('body')} rows={2} />
          </Field>
        </div>
        <p className="text-xs text-as-charcoal/50">
          A popup with no picture gets the Christmas artwork automatically while the season is on.
        </p>
      </div>
    </Card>
  )
}
