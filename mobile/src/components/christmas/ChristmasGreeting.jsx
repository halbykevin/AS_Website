// The season's greeting at the foot of Home — the app's twin of the band the
// AS Store website shows above its footer (ChristmasGreeting.jsx there). Says
// hello and points at the gift edit; the words are the admin's.

import { Pressable, View } from 'react-native';
import { useTheme } from '@/src/theme';
import { Text } from '@/src/ui';
import { SNOW, SNOW_FAINT, SNOW_MUTED, openChristmasLink } from '@/src/lib/christmas';
import { AsOrnament, Snow } from './Decor';

export default function ChristmasGreeting({ xmas }) {
  const theme = useTheme();
  const g = xmas?.greeting;
  if (!g?.enabled || !(g.heading || g.body)) return null;
  const h = xmas.hero || {};

  return (
    <View accessibilityRole="summary" style={{ borderRadius: theme.radii['3xl'], overflow: 'hidden', backgroundColor: xmas.color }}>
      {xmas.snow ? <Snow count={10} /> : null}
      <View style={{ padding: theme.spacing.xl, gap: theme.spacing.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.spacing.lg }}>
          <AsOrnament size={46} />
          <View style={{ flex: 1, gap: 4 }}>
            {g.heading ? (
              <Text variant="h3" weight="heavy" color={SNOW}>
                {g.heading}
              </Text>
            ) : null}
            {g.body ? (
              <Text variant="callout" color={SNOW_MUTED}>
                {g.body}
              </Text>
            ) : null}
          </View>
        </View>
        {h.buttonLabel && h.buttonHref ? (
          <Pressable
            onPress={() => openChristmasLink(h.buttonHref)}
            accessibilityRole="button"
            style={({ pressed }) => ({
              alignSelf: 'flex-start',
              height: 42,
              justifyContent: 'center',
              paddingHorizontal: theme.spacing.xl,
              borderRadius: theme.radii.pill,
              borderWidth: 1,
              borderColor: SNOW_FAINT,
              backgroundColor: pressed ? 'rgba(255,255,255,0.12)' : 'transparent'
            })}
          >
            <Text variant="callout" weight="semibold" color={SNOW}>
              {h.buttonLabel}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
