import { Image } from 'expo-image';
import { useState } from 'react';

import { type Server, serverIconUrl } from '@/lib/session';

const SIZE = 40;
const PRODUCT_ICON = require('../../assets/images/icon.png');

/** A server's own icon, or StroopwafelCast's: without one, on an older server, and when it can't be loaded. */
export function ServerIcon({ server }: { server: Server }) {
  const url = serverIconUrl(server);
  const [failed, setFailed] = useState<string | null>(null);
  const own = url && url !== failed ? url : null;
  return (
    <Image
      source={own ? { uri: own } : PRODUCT_ICON}
      onError={() => setFailed(own)}
      cachePolicy="disk"
      contentFit="contain"
      accessible={false}
      style={{ width: SIZE, height: SIZE, borderRadius: 9 }}
    />
  );
}
