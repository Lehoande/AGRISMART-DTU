import { useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import data from '../frontend/src/lib/vietnam-administrative-units.json';

type Area = { province: string; ward: string; district: string };
type Unit = { code: string; name: string };

const provinces = data.provinces.map(province => ({
  ...province,
  wards: [...province.wards, ...province.districts.flatMap(district => district.wards)]
    .map(ward => ({ ...ward, name: ward.name.trim() }))
    .sort((a, b) => a.name.localeCompare(b.name, 'vi')),
}));

function searchKey(value: string) {
  return value.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
}

export function currentVietnamArea(area: Area): Area | null {
  if (area.district.trim()) return null;
  const province = provinces.find(unit => unit.name === area.province.trim());
  const ward = province?.wards.find(unit => unit.name === area.ward.trim());
  return province && ward ? { province: province.name, ward: ward.name, district: '' } : null;
}

export const addressAreaError = 'Hãy chọn tỉnh/thành phố và xã/phường/đặc khu theo danh mục hiện hành.';

export function VietnamAddressFields({ value, onChange, disabled }: {
  value: Area; onChange: (area: Area) => void; disabled?: boolean;
}) {
  const [field, setField] = useState<'province' | 'ward' | null>(null);
  const [search, setSearch] = useState('');
  const province = provinces.find(unit => unit.name === value.province.trim());
  const area = currentVietnamArea(value);
  const fields = [
    { key: 'province', label: 'Tỉnh / thành phố', selection: province?.name, disabled },
    { key: 'ward', label: 'Xã / phường / đặc khu', selection: area?.ward, disabled: disabled || !province },
  ] as const;
  const label = fields.find(item => item.key === field)?.label;
  const options: Unit[] = field === 'province' ? provinces : province?.wards ?? [];
  const filtered = options.filter(unit => searchKey(unit.name).includes(searchKey(search)));

  return (
    <View style={styles.fields}>
      {fields.map(item => (
        <View key={item.key} style={styles.field}>
          <Text style={styles.muted}>{item.label}</Text>
          <Pressable accessibilityRole="button" disabled={item.disabled}
            accessibilityLabel={item.selection ? `${item.label}, ${item.selection}` : `Chọn ${item.label.toLowerCase()}`}
            style={[styles.option, item.disabled && styles.disabled]}
            onPress={() => { setSearch(''); setField(item.key); }}>
            <Text style={item.selection ? styles.selected : styles.muted}>{item.selection ?? `Chọn ${item.label.toLowerCase()}`}</Text>
            <Text style={styles.muted}>›</Text>
          </Pressable>
        </View>
      ))}
      {!!(value.province || value.ward) && !area && <Text style={styles.muted}>{addressAreaError}</Text>}
      <Modal visible={field !== null} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setField(null)}>
        <View style={styles.modal}>
          <View style={styles.option}>
            <Text accessibilityRole="header" style={styles.heading}>{label}</Text>
            <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setField(null)}><Text style={styles.selected}>Đóng</Text></Pressable>
          </View>
          <TextInput accessibilityLabel={`Tìm ${label?.toLowerCase() ?? 'địa chỉ'}`} placeholder="Nhập tên để tìm" placeholderTextColor="#64746a"
            style={styles.search} value={search} onChangeText={setSearch} />
          <FlatList data={filtered} keyboardShouldPersistTaps="handled" keyExtractor={unit => unit.code}
            ListEmptyComponent={<Text style={styles.muted}>Không tìm thấy địa chỉ phù hợp.</Text>}
            renderItem={({ item }) => (
              <Pressable accessibilityRole="button" style={styles.row} onPress={() => {
                if (field === 'province') {
                  onChange({ province: item.name, ward: item.code === province?.code && !value.district ? value.ward : '', district: '' });
                } else {
                  onChange({ province: value.province, ward: item.name, district: '' });
                }
                setField(null);
              }}>
                <Text style={styles.selected}>{item.name}</Text>
              </Pressable>
            )} />
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  fields: { gap: 10 },
  field: { gap: 5 },
  muted: { color: '#53675b' },
  selected: { color: '#153e2c', fontSize: 16, flexShrink: 1 },
  heading: { color: '#153e2c', fontSize: 18, fontWeight: '700', flexShrink: 1 },
  disabled: { opacity: 0.55 },
  option: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12,
    paddingHorizontal: 12, borderRadius: 10, borderColor: '#cad9cf', borderWidth: 1 },
  modal: { flex: 1, paddingHorizontal: 16, paddingTop: 48, backgroundColor: '#fff' },
  search: { marginVertical: 12, paddingHorizontal: 12, minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: '#cad9cf', color: '#153e2c' },
  row: { minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: '#cad9cf' },
});
