'use client'

import Icon from '@/components/Icon.jsx'
import { Badge, Field, Input, Select, Textarea, Toggle } from '@/components/admin/ui.jsx'
import { TONES } from '@/lib/christmas'

// /admin/settings -> Christmas. Edits settings.christmas; the API fills in every
// default and validates every link (server/src/christmas.js), so this only has
// to present the fields. Saved with the rest of the page by its Save button.

const TONE_OPTIONS = [
  { value: 'evergreen', label: 'Evergreen (recommended)' },
  { value: 'red', label: 'Deep red' },
  { value: 'dark', label: 'Dark' },
]

// The shop's calendar, which is the one the API judges the dates by.
const beirutToday = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Beirut', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())

const fmt = (d) =>
  d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''

export function christmasStatus(c) {
  if (!c?.enabled) return { tone: 'gray', label: 'Off' }
  const today = beirutToday()
  if (c.start && today < c.start) return { tone: 'amber', label: `Starts ${fmt(c.start)}` }
  if (c.end && today > c.end) return { tone: 'gray', label: 'Season ended' }
  return { tone: 'green', label: c.end ? `Live until ${fmt(c.end)}` : 'Live' }
}

export default function ChristmasSettings({ Section, value, onChange, categories = [] }) {
  if (!value) {
    return (
      <Section title="Christmas" summary="Needs the latest store API — deploy it to edit the season here.">
        <p className="text-sm text-admin-text/50">This API does not know about Christmas yet.</p>
      </Section>
    )
  }

  const c = value
  const set = (k, v) => onChange({ ...c, [k]: v })
  const setIn = (group, k, v) => onChange({ ...c, [group]: { ...c[group], [k]: v } })
  const status = christmasStatus(c)
  const parents = categories.filter((x) => !x.parentId)
  const childrenOf = (id) => categories.filter((x) => x.parentId === id)

  const rows = c.rows || []
  const setRow = (i, k, v) => set('rows', rows.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)))
  const chips = c.hero?.chips || []
  const setChip = (i, k, v) => setIn('hero', 'chips', chips.map((x, idx) => (idx === i ? { ...x, [k]: v } : x)))
  const price = (v) => (v === '' ? null : Number(v))

  return (
    <Section
      title="Christmas"
      badge={<Badge tone={status.tone}>{status.label}</Badge>}
      summary={
        c.enabled
          ? `${c.start ? fmt(c.start) : 'Now'} → ${c.end ? fmt(c.end) : 'until switched off'} · ${
              TONE_OPTIONS.find((t) => t.value === c.tone)?.label.replace(' (recommended)', '') || c.tone
            }`
          : 'The storefront is dressed as usual.'
      }
    >
      <p className="text-sm text-admin-text/50">
        Dresses the storefront for the season: a Christmas banner and gift rows at the top of the
        homepage, lights and snow, gold stars on the announcement bar, a gold link in the menu and a
        greeting above the footer. It switches itself on and off on the dates below (Beirut time).
        For a Christmas popup, choose the <span className="font-medium text-admin-text/70">Christmas</span>{' '}
        layout in Popup.
      </p>

      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold text-admin-text">Christmas on the storefront</span>
        <Toggle checked={c.enabled} onChange={(v) => set('enabled', v)} label={c.enabled ? 'On' : 'Off'} />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field label="From" hint="Blank = as soon as it is on.">
          <Input type="date" value={c.start || ''} onChange={(e) => set('start', e.target.value)} />
        </Field>
        <Field label="Until (inclusive)" hint="Blank = until switched off.">
          <Input type="date" value={c.end || ''} onChange={(e) => set('end', e.target.value)} />
        </Field>
        <Field label="Colour" hint="Behind the banner and greeting.">
          <div className="flex items-center gap-2">
            <span className="h-9 w-9 shrink-0 rounded-lg ring-1 ring-admin-line/15" style={{ background: TONES[c.tone] || TONES.evergreen }} />
            <Select value={c.tone} onChange={(e) => set('tone', e.target.value)}>
              {TONE_OPTIONS.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </Select>
          </div>
        </Field>
      </div>

      <div className="flex flex-wrap gap-x-8 gap-y-3">
        {[
          ['snow', 'Falling snow'],
          ['lights', 'String lights'],
          ['ornaments', 'Hanging baubles'],
        ].map(([k, label]) => (
          <div key={k} className="flex items-center gap-3">
            <span className="text-sm text-admin-text/70">{label}</span>
            <Toggle checked={c[k]} onChange={(v) => set(k, v)} label={c[k] ? 'On' : 'Off'} />
          </div>
        ))}
      </div>

      <h3 className="pt-2 text-sm font-bold uppercase tracking-wide text-admin-text/50">Homepage banner</h3>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold text-admin-text">Show the banner</span>
        <Toggle checked={c.hero.enabled} onChange={(v) => setIn('hero', 'enabled', v)} label={c.hero.enabled ? 'Shown' : 'Hidden'} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Small title">
          <Input value={c.hero.eyebrow} onChange={(e) => setIn('hero', 'eyebrow', e.target.value)} placeholder="Christmas at AS Store" />
        </Field>
        <Field label="Headline">
          <Input value={c.hero.heading} onChange={(e) => setIn('hero', 'heading', e.target.value)} placeholder="Tech worth unwrapping." />
        </Field>
      </div>
      <Field label="Text">
        <Textarea rows={2} value={c.hero.body} onChange={(e) => setIn('hero', 'body', e.target.value)} />
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Field label="Button">
          <Input value={c.hero.buttonLabel} onChange={(e) => setIn('hero', 'buttonLabel', e.target.value)} placeholder="Shop Christmas gifts" />
        </Field>
        <Field label="Button link" hint="Also where the menu's gold link and the greeting go.">
          <Input value={c.hero.buttonHref} onChange={(e) => setIn('hero', 'buttonHref', e.target.value)} placeholder="/category/…" />
        </Field>
        <Field label="Menu link label">
          <Input value={c.navLabel} onChange={(e) => set('navLabel', e.target.value)} placeholder="Christmas gifts" />
        </Field>
      </div>
      <Field label="Quick links title">
        <Input value={c.hero.chipsTitle} onChange={(e) => setIn('hero', 'chipsTitle', e.target.value)} placeholder="Gift guide" />
      </Field>
      <div className="space-y-2">
        <span className="block text-sm font-semibold text-admin-text">Quick links</span>
        <span className="block text-xs text-admin-text/45">
          A path on the store or a full link. <code>/shop?max=50</code> is everything up to $50;{' '}
          <code>/category/gaming-consoles</code> is a department.
        </span>
        {chips.map((x, i) => (
          <div key={i} className="flex items-center gap-2">
            <Input value={x.label} onChange={(e) => setChip(i, 'label', e.target.value)} placeholder="Label" className="flex-1" />
            <Input value={x.href} onChange={(e) => setChip(i, 'href', e.target.value)} placeholder="/shop?max=50" className="flex-1" />
            <button
              type="button"
              onClick={() => setIn('hero', 'chips', chips.filter((_, idx) => idx !== i))}
              className="shrink-0 rounded-lg p-2 text-admin-text/50 hover:bg-red-50 hover:text-red-600"
              title="Remove"
            >
              <Icon name="trash" className="h-4 w-4" />
            </button>
          </div>
        ))}
        {chips.length < 8 && (
          <button
            type="button"
            onClick={() => setIn('hero', 'chips', [...chips, { label: '', href: '' }])}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-as-red hover:underline"
          >
            <Icon name="plus" className="h-4 w-4" /> Add quick link
          </button>
        )}
      </div>

      <h3 className="pt-2 text-sm font-bold uppercase tracking-wide text-admin-text/50">Gift rows</h3>
      <p className="text-sm text-admin-text/50">
        Shown first on the homepage, each with a gold star, before the usual rows. A department
        includes its sub-categories; a price range leaves out “call for price” products. A row with
        nothing in it doesn’t appear.
      </p>
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 rounded-xl border border-admin-line/10 p-3 sm:grid-cols-[1.4fr_1.4fr_0.7fr_0.7fr_auto] sm:items-end">
            <Field label={i === 0 ? 'Title' : undefined}>
              <Input value={r.title} onChange={(e) => setRow(i, 'title', e.target.value)} placeholder="Gifts under $100" />
            </Field>
            <Field label={i === 0 ? 'Category' : undefined}>
              <Select value={r.category || ''} onChange={(e) => setRow(i, 'category', e.target.value)}>
                <option value="">Whole store</option>
                {parents.map((p) => [
                  <option key={p.id} value={p.slug}>
                    {p.name}
                  </option>,
                  ...childrenOf(p.id).map((ch) => (
                    <option key={ch.id} value={ch.slug}>
                      ↳ {ch.name}
                    </option>
                  )),
                ])}
              </Select>
            </Field>
            <Field label={i === 0 ? 'From $' : undefined}>
              <Input type="number" min={0} value={r.minPrice ?? ''} onChange={(e) => setRow(i, 'minPrice', price(e.target.value))} placeholder="Any" />
            </Field>
            <Field label={i === 0 ? 'Up to $' : undefined}>
              <Input type="number" min={0} value={r.maxPrice ?? ''} onChange={(e) => setRow(i, 'maxPrice', price(e.target.value))} placeholder="Any" />
            </Field>
            <button
              type="button"
              onClick={() => set('rows', rows.filter((_, idx) => idx !== i))}
              className="justify-self-start rounded-lg p-2 text-admin-text/50 hover:bg-red-50 hover:text-red-600 sm:justify-self-auto"
              title="Remove row"
            >
              <Icon name="trash" className="h-4 w-4" />
            </button>
          </div>
        ))}
        {rows.length < 6 && (
          <button
            type="button"
            onClick={() => set('rows', [...rows, { title: '', category: '', minPrice: null, maxPrice: null }])}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-as-red hover:underline"
          >
            <Icon name="plus" className="h-4 w-4" /> Add gift row
          </button>
        )}
      </div>

      <h3 className="pt-2 text-sm font-bold uppercase tracking-wide text-admin-text/50">Greeting above the footer</h3>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-semibold text-admin-text">Show the greeting</span>
        <Toggle checked={c.greeting.enabled} onChange={(v) => setIn('greeting', 'enabled', v)} label={c.greeting.enabled ? 'Shown' : 'Hidden'} />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Greeting">
          <Input value={c.greeting.heading} onChange={(e) => setIn('greeting', 'heading', e.target.value)} placeholder="Merry Christmas & a happy new year" />
        </Field>
        <Field label="Line under it">
          <Input value={c.greeting.body} onChange={(e) => setIn('greeting', 'body', e.target.value)} placeholder="From everyone at AS Store." />
        </Field>
      </div>
    </Section>
  )
}
