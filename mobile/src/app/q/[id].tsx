import { Redirect, useLocalSearchParams } from 'expo-router';

import { nodeForQr, reportPlace } from '@/lib/estimator';
import { rememberAfterSignIn } from '@/lib/afterSignIn';
import { useAuth } from '@/lib/auth';
import { useCampus } from '@/lib/useCampus';

/** Deep link of a printed QR sticker (evacuai://q/<id>): opens the hazard report with its place filled in. */
export default function Sticker() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { state } = useAuth();
  const { snapshot, error } = useCampus();

  if (state.status === 'loading') return null;
  if (state.status === 'signedOut') {
    rememberAfterSignIn(`/q/${id}`);
    return <Redirect href="/login" />;
  }
  if (!snapshot && !error) return null;
  const node = snapshot ? nodeForQr(snapshot, String(id)) : null;
  return <Redirect href={{ pathname: '/report', params: node ? reportPlace(node) : { unknown: '1' } }} />;
}
