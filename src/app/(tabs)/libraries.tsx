import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { $api } from '@/api/client';
import { TopBar } from '@/components/top-bar';
import { Failed, Loading, Muted } from '@/components/ui';
import { colors, radius, space, text } from '@/theme';

export default function Libraries() {
  const libraries = $api.useQuery('get', '/api/libraries');

  return (
    <SafeAreaView style={styles.page} edges={['top']}>
      <TopBar title="Libraries" />
      {libraries.isPending ? (
        <Loading />
      ) : libraries.isError ? (
        <Failed error={libraries.error} onRetry={() => libraries.refetch()} />
      ) : (
        <FlatList
          data={libraries.data.filter((l) => l.type === 'Movies' || l.type === 'Shows')}
          keyExtractor={(l) => l.id}
          contentContainerStyle={styles.list}
          renderItem={({ item: library }) => (
            <Pressable
              onPress={() => router.push(`/libraries/${library.id}`)}
              style={({ pressed }) => [styles.library, pressed && { opacity: 0.7 }]}>
              <Ionicons name={library.type === 'Movies' ? 'film-outline' : 'tv-outline'} size={22} color={colors.text} />
              <View style={{ flex: 1 }}>
                <Text style={styles.name}>{library.name}</Text>
                <Muted>
                  {library.type === 'Movies'
                    ? `${library.counts.movies} films`
                    : `${library.counts.series} series · ${library.counts.episodes} episodes`}
                </Muted>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textMuted} />
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  list: { padding: space.lg, gap: space.sm },
  library: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.card,
    borderRadius: radius,
    padding: space.lg,
  },
  name: { color: colors.text, fontSize: text.body, fontWeight: '600' },
});
