import { memo, useCallback, useRef } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { CalculatedResident, formatNumber } from "@water-meter/core";

type Props = {
  visible: boolean;
  // Stored order: top of the building first.
  rows: CalculatedResident[];
  warnings: string[];
  saveMessage: string | null;
  onChange: (id: number, current: string) => void;
  onClose: () => void;
};

export function ReadingsScreen({ visible, rows, warnings, saveMessage, onChange, onClose }: Props) {
  // Readings are taken from the bottom of the building up.
  const ordered = rows.map((row, index) => ({ row, number: index + 1 })).reverse();
  const remaining = rows.filter(row => !row.hasCurrent).length;

  const scroll = useRef<ScrollView>(null);
  const inputs = useRef(new Map<number, TextInput>());
  const offsets = useRef(new Map<number, number>());

  // Rows are memoized, so the callbacks they receive must never change.
  const latest = useRef({ ordered, onChange });
  latest.current = { ordered, onChange };

  const change = useCallback((id: number, text: string) => latest.current.onChange(id, text), []);
  const register = useCallback((id: number, input: TextInput | null) => {
    if (input) inputs.current.set(id, input);
    else inputs.current.delete(id);
  }, []);
  const layout = useCallback((id: number, y: number) => { offsets.current.set(id, y); }, []);
  // Keep the focused row near the top so the keyboard never covers it.
  const focused = useCallback((id: number) => {
    const y = offsets.current.get(id);
    if (y !== undefined) scroll.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
  }, []);
  const next = useCallback((id: number) => {
    const list = latest.current.ordered;
    const following = list[list.findIndex(item => item.row.id === id) + 1];
    if (following) inputs.current.get(following.row.id)?.focus();
    else inputs.current.get(id)?.blur();
  }, []);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <Pressable accessibilityRole="button" accessibilityLabel="إغلاق" style={styles.close} onPress={onClose}>
            <Ionicons name="close" size={25} color="#17332d" />
          </Pressable>
          <View style={styles.headerText}>
            <Text style={styles.title}>قراءات المياه</Text>
            <Text style={styles.remaining}>{remaining ? `باقي ${remaining} من ${rows.length}` : "اكتملت جميع القراءات"}</Text>
          </View>
          <View style={styles.close_spacer} />
        </View>

        {!!saveMessage && <Text style={styles.warning}>{saveMessage}</Text>}
        {!!warnings.length && <Text style={styles.warning}>{warnings.join(" ")}</Text>}

        <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {ordered.map(({ row, number }, position) => (
            <ReadingRow
              key={row.id}
              id={row.id}
              number={number}
              name={row.name}
              previous={row.previous}
              current={String(row.current)}
              hasCurrent={row.hasCurrent}
              usage={row.usage}
              // Amounts move with every entry until all readings are in.
              amount={remaining ? null : row.amount}
              isLast={position === ordered.length - 1}
              onChange={change}
              onNext={next}
              onFocus={focused}
              onLayout={layout}
              register={register}
            />
          ))}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const ReadingRow = memo(function ReadingRow({
  id, number, name, previous, current, hasCurrent, usage, amount, isLast,
  onChange, onNext, onFocus, onLayout, register
}: {
  id: number;
  number: number;
  name: string;
  previous: number;
  current: string;
  hasCurrent: boolean;
  usage: number;
  amount: number | null;
  isLast: boolean;
  onChange: (id: number, text: string) => void;
  onNext: (id: number) => void;
  onFocus: (id: number) => void;
  onLayout: (id: number, y: number) => void;
  register: (id: number, input: TextInput | null) => void;
}) {
  const ref = useCallback((input: TextInput | null) => register(id, input), [id, register]);

  return (
    <View style={styles.row} onLayout={event => onLayout(id, event.nativeEvent.layout.y)}>
      <View style={styles.rowHeader}>
        <Text style={styles.name}>{number}. {name}</Text>
        <Text style={styles.previous}>السابقة: {formatNumber(previous, 4)}</Text>
      </View>
      <TextInput
        ref={ref}
        style={[styles.input, hasCurrent && styles.filled, hasCurrent && usage < 0 && styles.negative]}
        value={current}
        keyboardType="decimal-pad"
        placeholder="القراءة الحالية"
        returnKeyType={isLast ? "done" : "next"}
        submitBehavior="submit"
        onChangeText={text => onChange(id, text)}
        onSubmitEditing={() => onNext(id)}
        onFocus={() => onFocus(id)}
      />
      <View style={styles.results}>
        <Text>الاستهلاك: <Text style={styles.bold}>{hasCurrent ? formatNumber(usage, 4) : "—"}</Text></Text>
        {amount !== null && <Text>المبلغ: <Text style={styles.bold}>{formatNumber(amount)} ₪</Text></Text>}
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#f3f7f6" },
  header: { height: 64, backgroundColor: "#fff", borderBottomColor: "#dbe7e3", borderBottomWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16 },
  close: { width: 42, height: 42, borderRadius: 21, backgroundColor: "#edf2f0", alignItems: "center", justifyContent: "center" },
  close_spacer: { width: 42 },
  headerText: { alignItems: "center" },
  title: { color: "#17332d", fontSize: 18, fontWeight: "900" },
  remaining: { color: "#12836f", fontWeight: "800", marginTop: 2 },
  warning: { backgroundColor: "#fff4d8", color: "#6d5310", padding: 10, textAlign: "right" },
  // The bottom padding lets the last rows scroll above the keyboard.
  content: { padding: 14, paddingBottom: 420 },
  row: { backgroundColor: "#fff", borderColor: "#dbe7e3", borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 10 },
  rowHeader: { flexDirection: "row-reverse", justifyContent: "space-between", alignItems: "center", marginBottom: 8 },
  name: { flex: 1, fontWeight: "800", color: "#17332d", textAlign: "right" },
  previous: { color: "#6d817c", fontSize: 12 },
  input: { borderColor: "#dbe7e3", borderWidth: 1, borderRadius: 10, padding: 11, fontSize: 18, color: "#17332d", textAlign: "right", backgroundColor: "#fbfdfc" },
  filled: { backgroundColor: "#e7f6f1", borderColor: "#12836f", borderWidth: 2 },
  negative: { backgroundColor: "#fdeaea", borderColor: "#c83c3c", color: "#8f1f1f", borderWidth: 2 },
  results: { flexDirection: "row-reverse", justifyContent: "space-between", marginTop: 8 },
  bold: { fontWeight: "800" }
});
