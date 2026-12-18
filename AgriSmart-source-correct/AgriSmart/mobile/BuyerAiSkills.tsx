import { useEffect, useState } from 'react';
import { agriTheme } from './theme';
import { Alert, BackHandler, Image, Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

type CustomSkill = { id: string; title: string; instructions: string };
export type SkillLibrary = { saved: string[]; custom: CustomSkill[] };
export const emptySkillLibrary: SkillLibrary = { saved: [], custom: [] };

const categories = ['Kỹ năng của tôi', 'Dành cho bạn', 'Mua sắm', 'Nguồn gốc', 'Đơn hàng'] as const;
type Category = typeof categories[number];
export const libraryFilters = ['Tất cả', 'Do tôi tạo', 'Do tôi thêm', 'Tích hợp sẵn'] as const;
export type LibraryFilter = typeof libraryFilters[number];
const integratedSkills = new Set(['find', 'shipping']);
const skillCatalog = [
  { id: 'find', title: 'Tìm nông sản đang bán', category: 'Mua sắm', description: 'Khám phá sản phẩm theo loại, giá và lượng hàng hiện có.' },
  { id: 'compare', title: 'So sánh lựa chọn', category: 'Mua sắm', description: 'So sánh nông sản theo giá, xuất xứ và số lượng còn bán.' },
  { id: 'budget', title: 'Mua theo ngân sách', category: 'Mua sắm', description: 'Tìm sản phẩm phù hợp với số tiền bạn định chi.' },
  { id: 'source', title: 'Xem nguồn gốc nông sản', category: 'Nguồn gốc', description: 'Hỏi về nơi thu hoạch, vùng trồng và cách tra mã QR.' },
  { id: 'cert', title: 'Tìm sản phẩm có chứng nhận', category: 'Nguồn gốc', description: 'Xem chứng nhận mà gian hàng đã khai báo.' },
  { id: 'shipping', title: 'Phí vận chuyển', category: 'Đơn hàng', description: 'Hỏi cách tính phí và điều kiện miễn phí giao hàng.' },
  { id: 'pay', title: 'Hướng dẫn thanh toán', category: 'Đơn hàng', description: 'Tìm hiểu cách thanh toán và kiểm tra trạng thái đơn.' },
  { id: 'returns', title: 'Hỗ trợ đổi trả', category: 'Đơn hàng', description: 'Tìm nơi gửi yêu cầu khi hàng bị hư, giao thiếu hoặc giao sai.' },
] as const;
type Skill = { id: string; title: string; description: string; category: Category };
const searchKey = (text: string) => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

function skillCommand(skill: Pick<Skill, 'id' | 'title'>) {
  const slug = searchKey(skill.title).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'ky-nang';
  return '/' + (skill.id.startsWith('custom-') ? slug + '-' + skill.id.slice(7) : slug);
}

export function resolveSkillQuestion(question: string, library: SkillLibrary): {
  question: string; skillId?: string; skillInstructions?: string;
} {
  const command = question.split(/\s/, 1)[0];
  if (!command.startsWith('/')) return { question };
  const catalogSkill = skillCatalog.find(item => skillCommand(item) === command.toLowerCase());
  const customSkill = library.custom.find(item => skillCommand(item) === command.toLowerCase());
  if (!catalogSkill && !customSkill) return { question };
  return {
    question: question.slice(command.length).trim(),
    ...(catalogSkill && { skillId: catalogSkill.id }),
    ...(customSkill && { skillInstructions: customSkill.instructions }),
  };
}

export function readSkillLibrary(value: SkillLibrary | undefined): SkillLibrary {
  const saved = Array.isArray(value?.saved) ? [...new Set(value.saved.filter(id => skillCatalog.some(skill => skill.id === id)))] : [];
  const custom = Array.isArray(value?.custom) ? value.custom.flatMap((item: CustomSkill & { prompt?: string }) => {
    if (!item || typeof item.id !== 'string' || typeof item.title !== 'string') return [];
    const instructions = item.instructions ?? item.prompt;
    if (typeof instructions !== 'string' || !instructions.trim()) return [];
    return [{ id: item.id, title: item.title, instructions: instructions.slice(0, 1000) }];
  }).slice(0, 30) : [];
  return { saved, custom };
}

export function BuyerAiSkills({ library, initialFilter, onChange, onTry, onBack }: {
  initialFilter?: LibraryFilter;
  library: SkillLibrary; onChange: (library: SkillLibrary) => void; onTry: (command: string) => void; onBack: () => void;
}) {
  const [category, setCategory] = useState<Category>(initialFilter ? 'Kỹ năng của tôi' : 'Dành cho bạn');
  const [libraryFilter, setLibraryFilter] = useState<LibraryFilter>(initialFilter ?? 'Tất cả');
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<Skill | null>(null);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const customSkills: Skill[] = library.custom.map(item => ({ ...item, description: item.instructions, category: 'Kỹ năng của tôi' }));
  const savedSkills = skillCatalog.filter(skill => library.saved.includes(skill.id));
  const builtInSkills = skillCatalog.filter(skill => integratedSkills.has(skill.id) && !library.saved.includes(skill.id));
  const personalSkills: Record<LibraryFilter, readonly Skill[]> = {
    'Tất cả': [...customSkills, ...savedSkills, ...builtInSkills],
    'Do tôi tạo': customSkills,
    'Do tôi thêm': savedSkills,
    'Tích hợp sẵn': builtInSkills,
  };
  const isPersonal = category === 'Kỹ năng của tôi';
  const skills = isPersonal ? personalSkills[libraryFilter]
    : skillCatalog.filter(skill => category === 'Dành cho bạn' || skill.category === category);
  const filter = searchKey(query.trim());
  const visible = skills.filter(skill => searchKey(skill.title + ' ' + skill.description).includes(filter));

  function back() {
    if (creating) { Keyboard.dismiss(); setCreating(false); }
    else if (selected) setSelected(null);
    else if (searchOpen) { Keyboard.dismiss(); setSearchOpen(false); setQuery(''); }
    else onBack();
  }

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => subscription.remove();
  }, [creating, selected, searchOpen, onBack]);

  function toggleSaved(id: string) {
    const saved = library.saved.includes(id) ? library.saved.filter(item => item !== id) : [id, ...library.saved];
    onChange({ ...library, saved });
  }

  function create() {
    if (!title.trim() || !instructions.trim() || library.custom.length >= 30) return;
    const id = 'custom-' + Date.now();
    onChange({ ...library, custom: [{ id, title: title.trim(), instructions: instructions.trim() }, ...library.custom] });
    setCreating(false);
    setTitle('');
    setInstructions('');
    setCategory('Kỹ năng của tôi');
    setLibraryFilter('Do tôi tạo');
    setSearchOpen(false);
    setQuery('');
    Keyboard.dismiss();
  }

  return <View style={styles.screen}>
    <View style={styles.header}>
      <Pressable accessibilityRole="button" accessibilityLabel="Quay lại" onPress={back} style={styles.iconButton}>
        <Image source={require('./assets/search-back.png')} style={styles.icon} />
      </Pressable>
      <Text accessibilityRole="header" numberOfLines={1} style={styles.heading}>Kỹ năng</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="Tìm kỹ năng" style={styles.iconButton}
          onPress={() => { if (searchOpen) { Keyboard.dismiss(); setQuery(''); } setSearchOpen(!searchOpen); }}>
          <Image source={require('./assets/search-action.png')} style={styles.icon} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Tạo kỹ năng" style={styles.iconButton}
          onPress={() => { if (library.custom.length >= 30) Alert.alert('Đã lưu tối đa 30 kỹ năng tự tạo.'); else { Keyboard.dismiss(); setCreating(true); } }}>
          <Image source={require('./assets/plus.png')} style={styles.icon} />
        </Pressable>
    </View>

      {searchOpen && <TextInput accessibilityLabel="Tìm kỹ năng" autoFocus value={query} onChangeText={setQuery}
        placeholder="Nhập tên hoặc chủ đề" placeholderTextColor="#596e61" returnKeyType="search" style={[styles.input, styles.search]} />}
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.categories}>
          {categories.map(item => <Pressable key={item} accessibilityRole="tab" accessibilityState={{ selected: item === category }}
            onPress={() => setCategory(item)} style={[styles.category, item === category && styles.categoryActive]}>
            <Text style={[styles.categoryLabel, item === category && styles.categoryLabelActive]}>{item}</Text>
          </Pressable>)}
        </ScrollView>
      </View>
      {isPersonal && <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.libraryFilters}>
          {libraryFilters.map(item => <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: item === libraryFilter }}
            onPress={() => setLibraryFilter(item)} style={[styles.libraryFilter, item === libraryFilter && styles.libraryFilterActive]}>
            <Text style={[styles.categoryLabel, item === libraryFilter && styles.categoryLabelActive]}>{item}</Text>
          </Pressable>)}
        </ScrollView>
      </View>}
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {visible.map(skill => {
          const saved = library.saved.includes(skill.id);
          const custom = skill.category === 'Kỹ năng của tôi';
          return <View key={skill.id} style={styles.card}>
            <Pressable accessibilityRole="button" onPress={() => { Keyboard.dismiss(); setSelected(skill); }} style={styles.cardBody}>
              <Text style={styles.title}>{skill.title}</Text>
              <Text numberOfLines={3} style={styles.description}>{skill.description}</Text>
              {isPersonal && <Text style={styles.skillOrigin}>{custom ? 'Do tôi tạo' : saved ? 'Do tôi thêm' : 'Tích hợp sẵn'}</Text>}
            </Pressable>
            {!custom && !isPersonal && <Pressable accessibilityRole="button" accessibilityLabel={(saved ? 'Bỏ lưu ' : 'Lưu ') + skill.title}
              accessibilityState={{ selected: saved }} onPress={() => toggleSaved(skill.id)} style={[styles.save, saved && styles.saved]}>
              <Image source={saved ? require('./assets/minus.png') : require('./assets/plus.png')} style={[styles.icon, !saved && styles.whiteIcon]} />
            </Pressable>}
          </View>;
        })}
        {!visible.length && <Text style={styles.description}>{filter ? 'Không tìm thấy kỹ năng phù hợp.' : 'Chưa có kỹ năng trong mục này.'}</Text>}
      </ScrollView>
    <Modal visible={creating} transparent animationType="slide" onRequestClose={back}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={back} />
        <View accessibilityViewIsModal style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <View style={styles.handle} />
            <Pressable accessibilityRole="button" accessibilityLabel="Đóng form tạo kỹ năng" style={[styles.iconButton, styles.close]} onPress={back}>
              <Image accessible={false} source={require('./assets/close.png')} style={styles.icon} />
            </Pressable>
            <Text accessibilityRole="header" style={styles.sheetTitle}>Tạo kỹ năng</Text>
          </View>
          <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetDetails} keyboardShouldPersistTaps="handled">
            <Text style={styles.label}>Tên kỹ năng</Text>
            <TextInput accessibilityLabel="Tên kỹ năng" placeholder="Ví dụ: Mua rau theo ngân sách" placeholderTextColor="#596e61" value={title} onChangeText={setTitle} maxLength={60} style={styles.input} />
            <Text style={styles.label}>Hướng dẫn xử lý</Text>
            <TextInput accessibilityLabel="Hướng dẫn xử lý" placeholder="Ví dụ: So sánh giá theo cùng đơn vị, rồi nêu sản phẩm còn hàng." placeholderTextColor="#596e61" multiline value={instructions} onChangeText={setInstructions} maxLength={1000} style={[styles.input, styles.promptInput]} />
          </ScrollView>
          <View style={styles.sheetActions}>
            <Pressable accessibilityRole="button" disabled={!title.trim() || !instructions.trim()} onPress={create} style={[styles.primary, (!title.trim() || !instructions.trim()) && styles.disabled]}>
              <Text style={styles.primaryLabel}>Lưu kỹ năng</Text>
            </Pressable>
          </View>
              </View>
            </KeyboardAvoidingView>
    </Modal>
    <Modal visible={selected !== null} transparent animationType="slide" onRequestClose={() => setSelected(null)}>
      <View style={styles.overlay}>
        <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={() => setSelected(null)} />
        {selected && <View accessibilityViewIsModal style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <View style={styles.handle} />
            <Pressable accessibilityRole="button" accessibilityLabel="Đóng chi tiết kỹ năng" style={[styles.iconButton, styles.close]}
              onPress={() => setSelected(null)}><Image accessible={false} source={require('./assets/close.png')} style={styles.icon} /></Pressable>
            <Text accessibilityRole="header" style={styles.sheetTitle}>{selected.title}</Text>
            <Text style={styles.sheetCategory}>{selected.category === 'Kỹ năng của tôi' ? 'Kỹ năng tự tạo' : selected.category}</Text>
          </View>
          <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetDetails}>
            <Text style={styles.description}>{selected.description}</Text>
          </ScrollView>
          <View style={styles.sheetActions}>
            <Pressable accessibilityRole="button" onPress={() => { setSelected(null); onTry(skillCommand(selected) + ' '); }} style={styles.primary}>
              <Text style={styles.primaryLabel}>Thử trong chat</Text>
            </Pressable>
        {selected.category === 'Kỹ năng của tôi' ? <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => {
          Alert.alert('Xóa kỹ năng này?', 'Kỹ năng tự tạo sẽ được xóa khỏi thiết bị.', [
            { text: 'Hủy', style: 'cancel' },
            { text: 'Xóa', style: 'destructive', onPress: () => { onChange({ ...library, custom: library.custom.filter(item => item.id !== selected.id) }); setSelected(null); } },
          ]);
        }}><Text style={styles.secondaryLabel}>Xóa kỹ năng</Text></Pressable> : <Pressable accessibilityRole="button" style={styles.secondary} onPress={() => toggleSaved(selected.id)}>
          <Text style={styles.secondaryLabel}>{library.saved.includes(selected.id) ? 'Bỏ lưu kỹ năng' : 'Lưu vào Kỹ năng của tôi'}</Text>
        </Pressable>}
          </View>
        </View>}
      </View>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f5f8f4' },
  header: { flexDirection: 'row', alignItems: 'center', paddingTop: Platform.OS === 'ios' ? 55 : 38, paddingBottom: 8, paddingHorizontal: 12, backgroundColor: '#eaf4eb' },
  heading: { flex: 1, color: '#163b27', fontSize: 21, fontWeight: '800', marginHorizontal: 8 },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  icon: { width: 20, height: 20, tintColor: '#14532d' },
  whiteIcon: { tintColor: '#fff' },
  categories: { paddingHorizontal: 16, paddingTop: 8, gap: 18 },
  category: { paddingVertical: 12, borderBottomWidth: 3, borderBottomColor: 'transparent' },
  categoryActive: { borderBottomColor: '#268253' },
  categoryLabel: { fontSize: 14, color: '#516259' },
  categoryLabelActive: { color: agriTheme.color.primaryHover, fontWeight: '800' },
  libraryFilters: { paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  libraryFilter: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: 'transparent', backgroundColor: '#edf1ed' },
  libraryFilterActive: { borderColor: '#44946a', backgroundColor: '#e6f4e9' },
  skillOrigin: { color: '#416650', fontSize: 12, fontWeight: '600' },
  content: { padding: 16, gap: 12 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, borderWidth: 1, borderColor: '#dbe7dd', backgroundColor: '#fff', padding: 14 },
  cardBody: { flex: 1, gap: 6, paddingVertical: 3 },
  title: { color: '#19362a', fontSize: 16, fontWeight: '800' },
  description: { color: '#52645a', fontSize: 14, lineHeight: 21 },
  save: { width: 44, height: 44, borderRadius: agriTheme.control.radius, alignItems: 'center', justifyContent: 'center', backgroundColor: agriTheme.color.primary },
  saved: { backgroundColor: '#e6f2e9' },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: '#10241880' },
  sheet: { maxHeight: '77%', borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: '#fff', overflow: 'hidden' },
  sheetHeader: { paddingTop: 12, paddingBottom: 12, paddingHorizontal: 52, alignItems: 'center', gap: 8 },
  handle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#b2c3b6', marginBottom: 4 },
  close: { position: 'absolute', top: 11, right: 8 },
  sheetTitle: { color: '#163b27', fontSize: 21, fontWeight: '800', textAlign: 'center' },
  sheetCategory: { color: '#52645a', fontSize: 13 },
  sheetScroll: { flexGrow: 0, flexShrink: 1 },
  sheetDetails: { paddingHorizontal: 20, paddingVertical: 12, gap: 12 },
  sheetActions: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: '#dbe7dd', gap: 3, paddingTop: 12,
    paddingHorizontal: 20, paddingBottom: Platform.OS === 'ios' ? 26 : 16 },
  label: { color: '#19362a', fontWeight: '700' },
  input: { minHeight: 44, color: '#19362a', borderWidth: 1, borderColor: '#c7d8cb', borderRadius: 10, backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 10 },
  search: { marginHorizontal: 16, marginTop: 10 },
  promptInput: { minHeight: 105, textAlignVertical: 'top' },
  primary: { minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 10, padding: 10, backgroundColor: '#196d44' },
  primaryLabel: { color: '#fff', fontWeight: '800' },
  disabled: { opacity: 0.5 },
  secondary: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  secondaryLabel: { color: '#14532d', fontWeight: '700' },
});
