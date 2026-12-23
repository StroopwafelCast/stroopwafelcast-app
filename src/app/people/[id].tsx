import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { $api } from '@/api/client';
import { PosterCard } from '@/components/cards';
import { BackButton } from '@/components/top-bar';
import { Failed, Loading, Muted } from '@/components/ui';
import { imageSource } from '@/lib/images';
import { colors, space, text } from '@/theme';

export default function PersonPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { width } = useWindowDimensions();
  const person = $api.useQuery('get', '/api/people/{id}', { params: { path: { id } } });
  const columns = 3;
  const cardWidth = (width - space.lg * 2 - space.md * (columns - 1)) / columns;

  return (
    <SafeAreaView style={styles.page} edges={['top']}>
      <View style={styles.head}>
        <BackButton />
      </View>
      {person.isPending ? (
        <Loading />
      ) : person.isError ? (
        <Failed error={person.error} onRetry={() => person.refetch()} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.top}>
            <View style={styles.face}>
              {person.data.image && (
                <Image source={imageSource(person.data.image, 96)} style={StyleSheet.absoluteFill} contentFit="cover" />
              )}
            </View>
            <View style={{ flex: 1, gap: space.xs }}>
              <Text style={styles.name}>{person.data.name}</Text>
              {!!person.data.birthday && (
                <Muted>
                  {[person.data.birthday, person.data.deathday].filter(Boolean).join(' – ')}
                  {person.data.birthplace ? ` · ${person.data.birthplace}` : ''}
                </Muted>
              )}
            </View>
          </View>
          {!!person.data.biography && (
            <Text style={styles.bio} numberOfLines={8}>
              {person.data.biography}
            </Text>
          )}
          <View style={styles.grid}>
            {person.data.credits.map((credit) => (
              <PosterCard key={credit.item.id} item={credit.item} width={cardWidth} />
            ))}
          </View>
        </ScrollView>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  head: { paddingHorizontal: space.lg, paddingVertical: space.sm },
  content: { padding: space.lg, gap: space.lg },
  top: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  face: { width: 96, height: 96, borderRadius: 48, backgroundColor: colors.card, overflow: 'hidden' },
  name: { color: colors.text, fontSize: text.heading, fontWeight: '700' },
  bio: { color: colors.text, fontSize: text.body, lineHeight: 20 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
});
