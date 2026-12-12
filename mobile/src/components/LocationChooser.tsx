import type { CampusNode, CampusSnapshot } from '@evacuai/routing';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Chips, Section } from '@/components/Chips';
import { Body, Button, Link, Message } from '@/components/ui';
import { nodeForQr, parseQr } from '@/lib/estimator';

/**
 * "Pick my room" (building → floor → room) as the main action, with scanning a QR sticker as an optional extra:
 * nobody should have to aim a camera in an emergency. Without onRoom (check-in) the scan is the main action.
 */
export function LocationChooser({ snapshot, onNode, onRoom, scanLabel = 'Scan QR sticker', hint = 'Find the EvacuAI QR sticker by the door of your room. Scanning it shares your exact location.', open, onCancel }: {
  snapshot: CampusSnapshot | null;
  onNode: (node: CampusNode) => void;
  onRoom?: (roomId: string) => void;
  scanLabel?: string;
  hint?: string;
  /** Start with the room picker open (the Change flow); its button then reads "Cancel" and calls onCancel. */
  open?: boolean;
  onCancel?: () => void;
}) {
  const [mode, setMode] = useState<'none' | 'pick' | 'scan'>(open ? 'pick' : 'none');
  const [pick, setPick] = useState<{ building?: string; level?: number }>({});
  const [error, setError] = useState<string | null>(null);
  const [permission, requestPermission] = useCameraPermissions();

  // The camera closes when the user leaves the screen (another screen on top, or back).
  useFocusEffect(useCallback(() => () => setMode(m => (m === 'scan' ? 'none' : m)), []));

  async function toggleScan() {
    if (mode === 'scan') return setMode('none');
    if (!permission?.granted && !(await requestPermission()).granted) return setError('Camera permission is needed to scan the QR sticker. You can pick your room instead.');
    setMode('scan');
  }

  function onScanned(data: string) {
    if (!snapshot || mode !== 'scan') return;
    const qr = parseQr(data);
    const node = qr ? nodeForQr(snapshot, qr) : null;
    if (!node) return setError('That is not an EvacuAI QR sticker (or it is out of date). Try another one or pick your room.');
    setError(null);
    setMode('none');
    onNode(node);
  }

  // Never guess the building: with several, the user taps one first. A lone building leaves nothing to guess.
  const building = snapshot?.buildings.find(b => b.id === pick.building) ?? (snapshot?.buildings.length === 1 ? snapshot.buildings[0] : undefined);
  const rooms = snapshot && building && pick.level !== undefined
    ? snapshot.rooms.filter(r => r.building === building.id && r.level === pick.level && r.type !== 'corridor') : [];

  return (
    <>
      {onRoom ? (
        <>
          {/* One method at a time: choosing a room turns the QR scan off, and scanning hides the room picker. */}
          {mode !== 'scan' ? (
            <Button label={mode === 'pick' ? (open ? 'Cancel' : 'Cancel room pick') : 'Pick my room'} variant={mode === 'pick' ? 'secondary' : 'primary'}
              onPress={() => { if (mode === 'pick' && open) onCancel?.(); setMode(m => (m === 'pick' ? 'none' : 'pick')); }} />
          ) : null}
          {mode !== 'pick' || open ? <Link label={mode === 'scan' ? 'Close scanner' : scanLabel} onPress={toggleScan} /> : null}
        </>
      ) : (
        <Button label={mode === 'scan' ? 'Close scanner' : scanLabel} variant="secondary" onPress={toggleScan} />
      )}
      {mode === 'none' ? <Body muted style={styles.hint}>{hint}</Body> : null}
      <Message text={error} />

      {mode === 'scan' ? (
        <View style={styles.camera}>
          <CameraView style={StyleSheet.absoluteFill} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={r => onScanned(r.data)} />
          <View style={styles.close}><Button label="Close" variant="secondary" onPress={() => setMode('none')} /></View>
        </View>
      ) : null}

      {mode === 'pick' && snapshot && onRoom ? (
        <>
          {snapshot.buildings.length > 1 ? (
            <Section label="Building">
              <Chips items={snapshot.buildings.map(b => ({ key: b.id, label: b.name }))} active={building?.id ?? null}
                onSelect={id => setPick({ building: id })} />
            </Section>
          ) : null}
          <Section label="Floor">
            <Chips items={(building?.floors ?? []).map(f => ({ key: String(f.level), label: f.name }))}
              active={pick.level !== undefined ? String(pick.level) : null} onSelect={l => setPick(p => ({ ...p, level: Number(l) }))} />
          </Section>
          {rooms.length ? (
            <Section label="Room">
              <Chips items={rooms.map(r => ({ key: r.id, label: r.name }))} active={null}
                onSelect={id => { setMode('none'); onRoom(id); }} />
            </Section>
          ) : null}
        </>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  camera: { height: 280, borderRadius: 12, overflow: 'hidden', backgroundColor: '#000' },
  hint: { fontSize: 14, lineHeight: 20 },
  close: { position: 'absolute', right: 8, bottom: 8 },
});
