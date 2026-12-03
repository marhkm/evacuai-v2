import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Chips, Section } from '@/components/Chips';
import { Body, Button, Field, Heading, Message, Screen } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

type Form = {
  kind: string; title: string; intro: string; scale: string[];
  groups: { name: string; items: { key: string; text: string }[] }[];
  answers: Record<string, number>; comment: string | null;
};

/** Alpha and acceptance testing (manuscript Tables 33 and 34): one answer per statement; sending again updates it. */
export default function EvaluateScreen() {
  const { state, token } = useAuth();
  const [forms, setForms] = useState<Form[] | null>(null);
  const [kind, setKind] = useState('acceptance');
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** Shows a form with this person's earlier answers (they can change them). */
  function open(all: Form[], next: string) {
    const f = all.find(x => x.kind === next);
    setKind(next);
    setAnswers(f?.answers ?? {});
    setComment(f?.comment ?? '');
    setSent(null);
    setError(null);
  }

  useEffect(() => {
    if (!token) return;
    api<{ forms: Form[] }>('/api/evaluation', { token })
      .then(r => { setForms(r.forms); open(r.forms, 'acceptance'); })
      .catch(e => setError((e as Error).message));
  }, [token]);

  const form = forms?.find(f => f.kind === kind);

  if (state.status === 'loading') return null;
  if (state.status === 'signedOut') return <Redirect href="/login" />;

  const keys = form?.groups.flatMap(g => g.items.map(i => i.key)) ?? [];
  const missing = keys.filter(k => !answers[k]).length;

  async function submit() {
    if (!form) return;
    setError(null);
    setSent(null);
    if (missing) return setError(`Please rate all statements (${missing} left).`);
    setBusy(true);
    try {
      const res = await api<{ message: string }>(`/api/evaluation/${form.kind}`, { method: 'PUT', token, body: { answers, comment: comment.trim() || null } });
      setSent(res.message);
      setForms(fs => fs?.map(f => (f.kind === form.kind ? { ...f, answers, comment: comment.trim() || null } : f)) ?? null);
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen title="Evaluate EvacuAI">
      <Section label="Which evaluation?">
        <Chips items={(forms ?? []).map(f => ({ key: f.kind, label: f.title }))} active={kind} onSelect={k => open(forms ?? [], k)} tone="ink" />
      </Section>
      {form ? (
        <>
          <Body muted>{form.intro}</Body>
          {form.groups.map(g => (
            <View key={g.name} style={{ gap: 16 }}>
              {form.groups.length > 1 ? <Heading>{g.name}</Heading> : null}
              {g.items.map(i => (
                <Section key={i.key} label={i.text}>
                  <Chips items={form.scale.map((label, n) => ({ key: String(n + 1), label, a11yLabel: `${label} for ${i.text.split(':')[0]}` }))}
                    active={answers[i.key] ? String(answers[i.key]) : null} onSelect={v => setAnswers(a => ({ ...a, [i.key]: Number(v) }))} />
                </Section>
              ))}
            </View>
          ))}
          <Field label="Comment (optional)" value={comment} onChangeText={setComment} multiline maxLength={1000}
            placeholder="What should we improve?" autoCapitalize="sentences" />
        </>
      ) : null}
      <Message text={error} />
      <Message text={sent} kind="info" />
      {form ? <Button label={form.answers && Object.keys(form.answers).length ? 'Update my ratings' : 'Send ratings'} onPress={submit} busy={busy} /> : null}
    </Screen>
  );
}
