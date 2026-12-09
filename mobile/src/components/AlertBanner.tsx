import { useEffect, useState } from 'react';
import { AccessibilityInfo, Pressable, Text, View } from 'react-native';
import Svg, { Defs, Line, Pattern, Rect } from 'react-native-svg';

import { AlertSheet } from '@/components/AlertSheet';
import { alertTitle, alertTranslations, type AlertItem } from '@/lib/alerts';
import { fonts, makeStyles, useTheme } from '@/theme';

/** Black and yellow hazard tape, top and bottom of the alert band. */
function Stripes({ color }: { color: string }) {
  return (
    <Svg width="100%" height={12} accessible={false}>
      <Defs>
        <Pattern id="hazard" width={18} height={12} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <Line x1={0} y1={0} x2={0} y2={12} stroke={color} strokeWidth={9} />
        </Pattern>
      </Defs>
      <Rect width="100%" height={12} fill="url(#hazard)" />
    </Svg>
  );
}

/**
 * The alert "hero" band: black and yellow warning style with hazard-tape edges, so it reads as urgent at a glance;
 * the title says [DRILL] when it is practice. Tapping opens the alert details.
 */
export function AlertBanner({ alert }: { alert: AlertItem }) {
  const s = useStyles();
  const c = useTheme();
  const [open, setOpen] = useState(false);
  const spoken = [alertTitle(alert), alert.message, ...alertTranslations(alert)].join('. ');
  // A button (it opens the details), so it is announced once when it appears instead of by an alert role.
  useEffect(() => { AccessibilityInfo.announceForAccessibility(spoken); }, [alert.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
    <Pressable
      accessibilityRole="button"
      accessibilityLiveRegion="assertive"
      accessibilityLabel={spoken}
      accessibilityHint="Shows the alert details"
      onPress={() => setOpen(true)}
      style={s.banner}
    >
      <Stripes color={c.hazardYellow} />
      <View style={s.body}>
        <Text style={s.title}>{alertTitle(alert)}</Text>
        <Text style={s.message}>{alert.message}</Text>
        {alertTranslations(alert).map(t => <Text key={t} style={s.translation}>{t}</Text>)}
      </View>
      <Stripes color={c.hazardYellow} />
    </Pressable>
    {open ? <AlertSheet alert={alert} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

const useStyles = makeStyles(c => ({
  banner: { borderRadius: 14, overflow: 'hidden', backgroundColor: c.hazardFill, borderWidth: 3, borderColor: c.hazardYellow },
  body: { padding: 16, gap: 6 },
  title: { fontFamily: fonts.display, color: c.hazardYellow, fontSize: 30, lineHeight: 32, letterSpacing: 0.8, textTransform: 'uppercase' },
  message: { fontFamily: fonts.bodySemi, color: c.onColor, fontSize: 17, lineHeight: 24 },
  translation: { fontFamily: fonts.body, color: c.onColor, fontSize: 15, lineHeight: 21, opacity: 0.92 },
}));
