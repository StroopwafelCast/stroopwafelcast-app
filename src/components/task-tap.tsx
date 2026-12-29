import { useRouter } from 'expo-router';
import { useEffect } from 'react';

import { transfers } from '../../modules/downloads';

/** A tap on the iPhone's download progress opens the Downloads page, as Android's notification does with its link. */
export function TaskTap() {
  // The hook's router waits for the first page; the imported one throws when the tap starts the app.
  const router = useRouter();

  useEffect(() => {
    const open = () => {
      if (!transfers?.takeTaskTap?.()) return;
      if (router.canDismiss()) router.dismissAll();
      router.navigate('/downloads');
    };
    open(); // the tap that started the app
    const sub = transfers?.takeTaskTap && transfers.addListener?.('onTaskTap', open);
    return () => sub?.remove();
  }, [router]);
  return null;
}
