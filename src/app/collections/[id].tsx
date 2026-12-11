import { useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { $api } from '@/api/client';
import { PosterCard } from '@/components/cards';
import { BackButton } from '@/components/top-bar';
import { Failed, Loading } from '@/components/ui';
import { colors, space, text } from '@/theme';

export default function CollectionPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width } = useWindowDimensions();
  const collection = $api.useQuery('get', '/api/collections/{id}', { params: { path: { id } } });
  const columns = 3;
  const cardWidth = (width - space.lg * 2 - space.md * (columns - 1)) / columns;

  return (
    <SafeAreaView style={styles.page} edges={['top']}>
      <View style={styles.head}>
        <BackButton />
        <Text style={styles.title} numberOfLines={1}>
          {collection.data?.name ?? ''}
        </Text>
      </View>
      {collection.isPending ? (
        <Loading />
      ) : collection.isError ? (
        <Failed error={collection.error} onRetry={() => collection.refetch()} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {!!collection.data.overview && <Text style={styles.overview}>{collection.data.overview}</Text>}
          <View style={styles.grid}>
            {collection.data.items.map((item) => (
              <PosterCard key={item.id} item={item} width={cardWidth} />
            ))}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  title: { color: colors.text, fontSize: text.heading, fontWeight: '700', flex: 1 },
  content: { padding: space.lg, gap: space.lg },
  overview: { color: colors.text, fontSize: text.body, lineHeight: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
});
