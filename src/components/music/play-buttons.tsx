import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, View } from 'react-native';

import { Button } from '@/components/ui';
import { playTracks, type Track } from '@/lib/audio';
import { colors, space } from '@/theme';

/** Play and Shuffle for a page's songs. */
export function PlayButtons({ tracks }: { tracks: Track[] }) {
  return (
    <View style={styles.row}>
      <Button
        title="Play"
        disabled={!tracks.length}
        icon={<Ionicons name="play" size={16} color={colors.primaryText} />}
        onPress={() => playTracks(tracks, 0)}
      />
      <Button
        title="Shuffle"
        variant="secondary"
        disabled={!tracks.length}
        icon={<Ionicons name="shuffle" size={18} color={colors.text} />}
        onPress={() => playTracks(tracks, null, true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', gap: space.sm } });
