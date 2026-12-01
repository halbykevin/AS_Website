// The Christmas banner — the app's twin of the AS Store homepage banner
// (as_store/src/components/christmas/ChristmasHero.jsx): the season's colour,
// falling snow, the AS bauble, the headline, a gold button to the gift edit and
// the gift guide's quick links. Every word and link is the admin's (AS Store
// admin → Settings → Christmas); the decorations are switches there too.
//
// `compact` is the Shop tab's version: the list of products is what that tab
// is for, so the banner there keeps the headline and the quick links and drops
// the paragraph and the bauble.

import { Pressable, ScrollView, View } from 'react-native';
import { useTheme } from '@/src/theme';
import { Text, Icon } from '@/src/ui';
import { GOLD, SNOW, SNOW_FAINT, SNOW_MUTED, openChristmasLink } from '@/src/lib/christmas';
import { AsOrnament, Snow, SnowDrift, Star } from './Decor';

export default function ChristmasHero({ xmas, compact = false, pageColor }) {
  const theme = useTheme();
  const h = xmas?.hero;
  if (!h?.enabled) return null;
  const chips = (Array.isArray(h.chips) ? h.chips : []).filter(c => c?.label && c?.href);
  const ornament = xmas.ornaments && !compact;

  return (
    <View
      accessibilityRole="summary"
      accessibilityLabel={h.eyebrow || 'Christmas gift guide'}
      style={{ borderRadius: theme.radii['3xl'], overflow: 'hidden', backgroundColor: xmas.color }}
    >
      {xmas.snow ? <Snow count={compact ? 14 : 22} /> : null}
      {ornament ? <AsOrnament hanging size={52} style={{ position: 'absolute', right: 18, top: 0 }} /> : null}

      <View style={{ padding: theme.spacing.xl, paddingBottom: theme.spacing['3xl'], gap: theme.spacing.md }}>
        <View style={{ gap: theme.spacing.sm, paddingRight: ornament ? 64 : 0 }}>
          {h.eyebrow ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Star size={13} />
              <Text variant="overline" color={GOLD} style={{ letterSpacing: 2 }}>
                {h.eyebrow.toUpperCase()}
              </Text>
            </View>
          ) : null}
          {h.heading ? (
            <Text variant={compact ? 'h2' : 'display'} color={SNOW} weight="black" style={compact ? null : { fontSize: 34, lineHeight: 38 }}>
              {h.heading}
            </Text>
          ) : null}
          {h.body && !compact ? (
            <Text variant="body" color={SNOW_MUTED}>
              {h.body}
            </Text>
          ) : null}
        </View>

        {h.buttonLabel && h.buttonHref ? (
          <Pressable
            onPress={() => openChristmasLink(h.buttonHref)}
            accessibilityRole="button"
            style={({ pressed }) => ({
              alignSelf: 'flex-start',
              flexDirection: 'row',
              alignItems: 'center',
              gap: 8,
              height: 46,
              paddingHorizontal: theme.spacing.xl,
              borderRadius: theme.radii.pill,
              backgroundColor: GOLD,
              opacity: pressed ? 0.85 : 1,
              marginTop: 2
            })}
          >
            <Icon name="gift-outline" size={18} color={theme.colors.inverse} />
            <Text variant="callout" weight="bold" color={theme.colors.inverse}>
              {h.buttonLabel}
            </Text>
          </Pressable>
        ) : null}

        {chips.length ? (
          <View style={{ gap: theme.spacing.sm }}>
            {h.chipsTitle && !compact ? (
              <Text variant="overline" color={SNOW_MUTED} style={{ letterSpacing: 1.6 }}>
                {h.chipsTitle.toUpperCase()}
              </Text>
            ) : null}
            {/* Bleeds to the card's edges so the row scrolls under them rather
                than stopping short of a visible margin. */}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={{ marginHorizontal: -theme.spacing.xl }}
              contentContainerStyle={{ paddingHorizontal: theme.spacing.xl, gap: theme.spacing.sm }}
            >
              {chips.map((c, i) => (
                <Pressable
                  key={`${c.href}-${i}`}
                  onPress={() => openChristmasLink(c.href)}
                  accessibilityRole="link"
                  style={({ pressed }) => ({
                    height: 38,
                    justifyContent: 'center',
                    paddingHorizontal: theme.spacing.lg,
                    borderRadius: theme.radii.pill,
                    borderWidth: 1,
                    borderColor: SNOW_FAINT,
                    backgroundColor: pressed ? 'rgba(255,255,255,0.12)' : 'transparent'
                  })}
                >
                  <Text variant="callout" color={SNOW}>
                    {c.label}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ) : null}
      </View>

      <SnowDrift color={pageColor || theme.colors.background} />
    </View>
  );
}
