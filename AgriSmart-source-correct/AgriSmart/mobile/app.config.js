const variants = {
  buyer: { name: 'AgriSmart Người mua', slug: 'agrismart-buyer', id: 'vn.agrismart.buyer' },
  seller: { name: 'AgriSmart Seller', slug: 'agrismart-seller', id: 'vn.agrismart.seller' },
};

module.exports = ({ config }) => {
  const variant = process.env.EXPO_PUBLIC_APP_VARIANT || 'buyer';
  const app = variants[variant];
  const projectId = variant === 'seller' ? process.env.EXPO_SELLER_PROJECT_ID : process.env.EXPO_BUYER_PROJECT_ID;
  if (!app) throw new Error(`Unknown AgriSmart app variant: ${variant}`);

  return {
    ...config,
    name: app.name,
    slug: app.slug,
    scheme: app.slug,
    ...(projectId && { extra: { ...config.extra, eas: { ...config.extra?.eas, projectId } } }),
    plugins: [...(config.plugins ?? []), 'expo-secure-store', 'expo-sharing', ['expo-notifications', { color: '#14532d', defaultChannel: 'orders' }], ...(variant === 'buyer' ? [['expo-camera', {
        cameraPermission: 'Cho phép AgriSmart quét mã QR truy xuất nông sản.',
        recordAudioAndroid: false,
      }], 'expo-video'] : []), ['expo-image-picker', {
        photosPermission: 'Cho phép AgriSmart chọn ảnh từ thư viện.',
        microphonePermission: false,
      }]],
    ios: { ...config.ios, bundleIdentifier: app.id },
    android: { ...config.android, package: app.id },
  };
};
