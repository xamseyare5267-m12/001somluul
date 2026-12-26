import axios from './apiClient';

function decodeApplicationServerKey(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const decoded = window.atob(padded);
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
}

export async function enableIncomingCallPush(): Promise<void> {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    throw new Error('Qalabkani ma taageero ogeysiisyada wicitaanka.');
  }
  if (!window.isSecureContext) {
    throw new Error('Ogeysiisyadu waxay u baahan yihiin bog HTTPS ah.');
  }

  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const isInstalled = window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  if (isIOS && !isInstalled) {
    throw new Error('iPhone/iPad: ku dar SomLuul Home Screen-ka, kadibna mar kale fur.');
  }

  const config = await axios.get<{ enabled: boolean; publicKey: string | null }>('/api/push/config');
  if (!config.data.enabled || !config.data.publicKey) {
    throw new Error('Ogeysiisyada server-ka wali lama diyaarin. Maamulaha ha dejiyo VAPID keys-ka Vercel.');
  }

  const permission = Notification.permission === 'granted'
    ? 'granted'
    : await Notification.requestPermission();
  if (permission !== 'granted') {
    throw new Error('Oggolow notifications-ka SomLuul si wicitaanku kuu soo gaaro.');
  }

  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) {
    throw new Error('Service worker-ka SomLuul lama helin. Dib u cusboonaysii app-ka oo isku day.');
  }
  let subscription = await registration.pushManager.getSubscription();
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeApplicationServerKey(config.data.publicKey),
    });
  }

  await axios.post('/api/push/subscriptions', subscription.toJSON());
}

export async function disableIncomingCallPush(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration();
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;

  await axios.delete('/api/push/subscriptions', {
    data: { endpoint: subscription.endpoint },
  });
  await subscription.unsubscribe();
}
