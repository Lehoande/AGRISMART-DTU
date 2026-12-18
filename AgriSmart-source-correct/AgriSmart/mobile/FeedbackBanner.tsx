import { StyleSheet, Text, View } from 'react-native';
import { agriTheme } from './theme';

export function FeedbackBanner({ message, tone }: { message: string; tone: 'success' | 'error' | 'warning' }) {
  return <View style={[styles.container, styles[tone]]} accessibilityLiveRegion="polite">
    <Text accessibilityRole="alert" style={[styles.text, styles[`${tone}Text`]]}>{message}</Text>
  </View>;
}

const styles = StyleSheet.create({
  container: { borderRadius: 10, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 10 },
  text: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  success: { backgroundColor: agriTheme.color.secondary, borderColor: '#bbf7d0' },
  successText: { color: agriTheme.color.forest },
  error: { backgroundColor: '#fef2f2', borderColor: '#fecaca' },
  errorText: { color: agriTheme.color.destructive },
  warning: { backgroundColor: '#fff7ed', borderColor: '#fed7aa' },
  warningText: { color: '#9a3412' },
});
