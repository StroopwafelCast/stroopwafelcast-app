import { useKeepAwake } from 'expo-keep-awake';
import { NavigationBar } from 'expo-navigation-bar';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { LivePlayer } from '@/components/live/live-player';
import { useChannels } from '@/components/live/use-live';
import { Button } from '@/components/ui';
import { inGroup } from '@/lib/live';
import { useMobileData } from '@/lib/network';
import { colors, space, text } from '@/theme';

export default function LiveRoute() {
  const { id: first, group } = useLocalSearchParams<{ id: string; group?: string }>();
  const [id, setId] = useState(first);
  /** Each turn is a new player for the same channel, which goes on `from` where the one before was. */
  const [again, setAgain] = useState<{ turn: number; from?: number }>({ turn: 0 });
  const onAgain = useCallback((from?: number) => setAgain(({ turn }) => ({ turn: turn + 1, from })), []);
  const onChannel = (next: string) => {
    setId(next);
    setAgain({ turn: 0 });
  };
  const channels = useChannels(true);
  const list = useMemo(() => inGroup(channels.data ?? [], group), [channels.data, group]);
  // Live TV has one size: on mobile data the app asks each time, also when the phone leaves Wi-Fi while watching.
  const mobile = useMobileData();
  const [allowed, setAllowed] = useState(false);

  useKeepAwake();

  return (
    <View style={styles.page}>
      <StatusBar hidden />
      <NavigationBar hidden />
      {mobile && !allowed ? (
        <View style={styles.ask}>
          <Text style={styles.question}>Watch over mobile data?</Text>
          <View style={styles.answers}>
            <Button title="Cancel" variant="secondary" onPress={() => router.back()} />
            <Button title="Watch" onPress={() => setAllowed(true)} />
          </View>
        </View>
      ) : (
        <LivePlayer
          key={`${id} ${again.turn}`}
          id={id}
          channels={list}
          onChannel={onChannel}
          from={again.from}
          onAgain={onAgain}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#000' },
  ask: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.lg },
  question: { color: colors.text, fontSize: text.title, fontWeight: '600' },
  answers: { flexDirection: 'row', gap: space.sm },
});
