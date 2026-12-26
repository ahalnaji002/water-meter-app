import { useEffect, useMemo, useState, useRef } from "react";
import {
  Alert,
  I18nManager,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";

import {
  SafeAreaProvider,
  SafeAreaView
} from "react-native-safe-area-context";

import { Ionicons } from "@expo/vector-icons";

import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { StatusBar } from "expo-status-bar";
import { exportPeriod } from "./exportPeriod";
import { chooseBackup, shareBackup } from "./backupFiles";
import { ReadingsScreen } from "./ReadingsScreen";
import {
  AppState,
  PeriodSummary,
  calculate,
  canClosePeriod,
  closePeriod,
  createInitialState,
  formatNumber,
  restoreState,
  createSaveQueue,
  numberValue,
  updateSavedPeriod
} from "@water-meter/core";

const STORAGE_KEY = "water-meter-mobile-v1";
const DEVELOPER_KEY = "water-meter-developer-v1";
const persist = createSaveQueue(value => AsyncStorage.setItem(STORAGE_KEY, value));

I18nManager.allowRTL(true);

type PeriodEditDraft = {
  date: string;
  electricityPrevious: string;
  electricityCurrent: string;
  price: string;
  discount: string;
  residents: Array<{ id: number; name: string; previous: string; current: string }>;
};

const periodToDraft = (period: PeriodSummary): PeriodEditDraft => ({
  date: period.date,
  electricityPrevious: String(period.electricityPrevious),
  electricityCurrent: String(period.electricityCurrent),
  price: String(period.price),
  discount: String(period.discount),
  residents: period.residents.map(row => ({
    id: row.id, name: row.name, previous: String(row.previous), current: String(row.current)
  }))
});

export default function App() {
  const [state, setStateValue] = useState<AppState>(createInitialState);
  const [ready, setReady] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState<"xlsx" | "pdf" | null>(null);
  const [backupBusy, setBackupBusy] = useState<"export" | "import" | null>(null);
  const [managingResidents, setManagingResidents] = useState(false);
  const [newResidentName, setNewResidentName] = useState("");
  const [newResidentPrevious, setNewResidentPrevious] = useState("");
  const [editingPeriod, setEditingPeriod] = useState<PeriodEditDraft | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [readingsOpen, setReadingsOpen] = useState(false);
  const [developerMode, setDeveloperMode] = useState(false);
  const [developerPin, setDeveloperPin] = useState("");
  const [pinInput, setPinInput] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const exportLock = useRef(false);
  const locked = useRef(false);

  const [selectedPeriodId, setSelectedPeriodId] = useState<string | null>(null);

  const [saveMessage, setSaveMessage] =
    useState<string | null>(null);

  const result = useMemo(() => calculate(state), [state]);

  const selectedPeriod =
    state.history.find(item => item.id === selectedPeriodId) ?? null;

  const handleExport = async (format: "xlsx" | "pdf") => {
    if (!selectedPeriod || exportLock.current) return;
    exportLock.current = true;
    setExporting(format);
    try { await exportPeriod(selectedPeriod, format); }
    catch (error) { Alert.alert("تعذر التصدير", error instanceof Error ? error.message : "أعد المحاولة. تأكد من توفر مساحة على الجهاز."); }
    finally { exportLock.current = false; setExporting(null); }
  };

  const exportBackup = async () => {
    if (backupBusy || locked.current) return;
    setBackupBusy("export");
    try { await shareBackup(state); }
    catch (error) { Alert.alert("تعذر إنشاء النسخة", error instanceof Error ? error.message : "أعد المحاولة."); }
    finally { setBackupBusy(null); }
  };

  const importBackup = async () => {
    if (backupBusy || locked.current) return;
    setBackupBusy("import");
    try {
      const restored = await chooseBackup();
      if (!restored) return;
      Alert.alert("استرجاع النسخة", "سيتم استبدال القراءات الحالية والسجل بالكامل بالنسخة المختارة. هل تريد المتابعة؟", [
        { text: "إلغاء", style: "cancel" },
        { text: "استرجاع", style: "destructive", onPress: async () => {
          if (locked.current) return;
          locked.current = true;
          setSaving(true);
          try { await setState(restored); setSelectedPeriodId(null); setSaveMessage("تم استرجاع النسخة الاحتياطية بنجاح."); }
          catch { Alert.alert("تعذر الاسترجاع", "لم يتم تغيير البيانات الحالية."); }
          finally { locked.current = false; setSaving(false); }
        }}
      ]);
    } catch (error) { Alert.alert("نسخة غير صالحة", error instanceof Error ? error.message : "تعذر قراءة الملف."); }
    finally { setBackupBusy(null); }
  };

  const electricityPreviousDraft = useNumberDraft(state.electricityPrevious, electricityPrevious =>
    patch({ electricityPrevious })
  );

  useEffect(() => {
    Promise.all([AsyncStorage.getItem(STORAGE_KEY), AsyncStorage.getItem(DEVELOPER_KEY)])
      .then(([raw, developerRaw]) => {
        if (raw) {
          setStateValue(restoreState(raw));
        }
        if (developerRaw) {
          try {
            const developer = JSON.parse(developerRaw);
            if (typeof developer.pin === "string") setDeveloperPin(developer.pin);
            if (typeof developer.enabled === "boolean") setDeveloperMode(developer.enabled);
          } catch {
            // A damaged access preference must not block the billing data.
          }
        }
      })
      .catch(() => setLoadError(true))
      .finally(() => setReady(true));
  }, []);

  const saveDeveloperAccess = async (pin: string, enabled: boolean) => {
    try {
      await AsyncStorage.setItem(DEVELOPER_KEY, JSON.stringify({ pin, enabled }));
      setDeveloperPin(pin);
      setDeveloperMode(enabled);
      setPinInput("");
      setPinConfirm("");
    } catch {
      Alert.alert("تعذر حفظ الإعداد", "لم تتغير صلاحية وضع المطور. أعد المحاولة.");
    }
  };

  const enableDeveloperMode = async () => {
    if (developerPin) {
      if (pinInput !== developerPin) return Alert.alert("رمز غير صحيح", "رمز وضع المطور غير صحيح.");
      await saveDeveloperAccess(developerPin, true);
      return;
    }
    if (!/^\d{4,8}$/.test(pinInput)) return Alert.alert("رمز غير صالح", "اختر رمزًا من 4 إلى 8 أرقام.");
    if (pinInput !== pinConfirm) return Alert.alert("الرمزان غير متطابقين");
    await saveDeveloperAccess(pinInput, true);
  };

  const disableDeveloperMode = () => {
    Alert.alert("إيقاف وضع المطور", "سيتم قفل تعديل البيانات الأساسية. البيانات التي حفظتها لن تتغير.", [
      { text: "إلغاء", style: "cancel" },
      { text: "إيقاف", onPress: () => void saveDeveloperAccess(developerPin, false) }
    ]);
  };

  const setState = async (next: AppState) => {
    await persist(next);
    setStateValue(next);
  };

  // Memoized reading rows call back between renders, so edits build on the latest state.
  const stateRef = useRef(state);
  stateRef.current = state;

  const patch = (values: Partial<AppState>) => {
    if (locked.current || loadError) return;
    const next = {
      ...stateRef.current,
      ...values
    };
    stateRef.current = next;
    setStateValue(next);
    setSaveMessage(null);
    void persist(next).catch(() => setSaveMessage("تعذر حفظ المسودة؛ لا تغلق التطبيق وأعد المحاولة."));
  };

  const updateResident = (id: number, values: object) => {
    patch({
      residents: stateRef.current.residents.map(row =>
        row.id === id
          ? { ...row, ...values }
          : row
      )
    });
  };

  const addResident = () => {
    const name = newResidentName.trim();
    const previous = numberValue(newResidentPrevious);
    if (!name) return Alert.alert("اسم المشترك مطلوب");
    if (!Number.isFinite(previous) || previous < 0) return Alert.alert("قراءة غير صالحة", "أدخل القراءة السابقة بشكل صحيح.");
    const id = Math.max(0, ...state.residents.map(row => row.id)) + 1;
    patch({ residents: [...state.residents, { id, name, previous, current: "" }] });
    setNewResidentName("");
    setNewResidentPrevious("");
  };

  const removeResident = (id: number, name: string) => {
    if (state.residents.length === 1) return Alert.alert("لا يمكن الحذف", "يجب أن يبقى مشترك واحد على الأقل.");
    Alert.alert("حذف المشترك", `حذف ${name} من الدورة الحالية والدورات القادمة؟ الدورات المحفوظة لن تتغير.`, [
      { text: "إلغاء", style: "cancel" },
      { text: "حذف", style: "destructive", onPress: () => patch({ residents: state.residents.filter(row => row.id !== id) }) }
    ]);
  };

  // "up" means up on screen, which is later in the stored (reversed) list.
  const moveResident = (id: number, direction: "up" | "down") => {
    const from = state.residents.findIndex(row => row.id === id);
    const to = direction === "up" ? from + 1 : from - 1;
    if (from < 0 || to < 0 || to >= state.residents.length) return;
    const residents = [...state.residents];
    [residents[from], residents[to]] = [residents[to], residents[from]];
    patch({ residents });
  };

  const savePeriodEdit = async () => {
    if (!selectedPeriod || !editingPeriod || locked.current) return;
    const candidate: PeriodSummary = {
      ...selectedPeriod,
      date: editingPeriod.date,
      electricityPrevious: numberValue(editingPeriod.electricityPrevious),
      electricityCurrent: numberValue(editingPeriod.electricityCurrent),
      price: numberValue(editingPeriod.price),
      discount: numberValue(editingPeriod.discount),
      residents: editingPeriod.residents.map(row => ({
        id: row.id,
        name: row.name.trim(),
        previous: numberValue(row.previous),
        current: numberValue(row.current),
        usage: 0,
        amount: 0
      }))
    };
    locked.current = true;
    setSaving(true);
    try {
      await setState(updateSavedPeriod(state, candidate));
      setEditingPeriod(null);
      setSaveMessage("تم تعديل الدورة وإعادة حسابها.");
    } catch (error) {
      Alert.alert("تعذر حفظ التعديل", error instanceof Error ? error.message : "راجع البيانات المدخلة.");
    } finally {
      locked.current = false;
      setSaving(false);
    }
  };


    const savePeriod = async () => {
      if (locked.current || loadError) return;
      const error = canClosePeriod(state, result);

      if (error) {
        setSaveMessage(error);
        return;
      }

      locked.current = true;
      setSaving(true);
      try {
        const nextState = closePeriod(state, result);

        await setState(nextState);

        setSaveMessage(
          "تم حفظ الدورة وترحيل القراءات بنجاح."
        );
      } catch (error) {
        setSaveMessage(
          "تعذر حفظ البيانات على الجهاز."
        );
      } finally {
        locked.current = false;
        setSaving(false);
      }
    };

  if (loadError) return <SafeAreaProvider><SafeAreaView style={styles.loading}><Text>تعذر قراءة البيانات المحفوظة. لم نغيّرها أو نستبدلها. أعد فتح التطبيق للمحاولة مجددًا.</Text></SafeAreaView></SafeAreaProvider>;

  if (!ready) {
    return (
      <SafeAreaProvider>
        <SafeAreaView style={styles.loading}>
          <Text>جاري تحميل البيانات…</Text>
        </SafeAreaView>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.safe}>
        <StatusBar style="dark" />

        <View style={styles.header}>
          <View style={styles.headerSide}>
            <Pressable accessibilityRole="button" accessibilityLabel="الإعدادات" style={styles.headerButton} onPress={() => setSettingsOpen(true)}>
              <Ionicons name="settings-outline" size={22} color="#fff" />
            </Pressable>
          </View>

          <View style={styles.headerCenter}>
            <Ionicons name="water-outline" size={24} color="#fff" />
            <Text style={styles.headerTitle}>حاسبة توزيع المياه</Text>
          </View>

          <View style={styles.headerSide} />
        </View>

        <Modal visible={settingsOpen} animationType="slide" onRequestClose={() => setSettingsOpen(false)}>
          <SafeAreaView style={styles.settingsSafe}>
            <View style={styles.settingsHeader}>
              <Pressable style={styles.settingsClose} onPress={() => setSettingsOpen(false)}>
                <Ionicons name="close" size={25} color="#17332d" />
              </Pressable>
              <Text style={styles.settingsTitle}>الإعدادات</Text>
              <View style={styles.headerSide} />
            </View>
            <ScrollView contentContainerStyle={styles.settingsContent} keyboardShouldPersistTaps="handled">
              <Section title="معلومات التطبيق">
                <InfoRow label="اسم التطبيق" value="حاسبة توزيع المياه" />
                <InfoRow label="الإصدار" value={Constants.expoConfig?.version ?? "1.0.0"} />
                <InfoRow label="المنصة" value="Android / React Native + Expo" />
                <Text style={styles.settingsDescription}>يحسب تكلفة الكهرباء بعد الخصم ويوزعها على المشتركين حسب استهلاك المياه.</Text>
              </Section>

              <Section title="صلاحية وضع المطور">
                <View style={[styles.developerStatus, developerMode ? styles.developerOn : styles.developerOff]}>
                  <Ionicons name={developerMode ? "lock-open-outline" : "lock-closed-outline"} size={22} color={developerMode ? "#12836f" : "#6d817c"} />
                  <Text style={[styles.developerStatusText, developerMode && { color: "#12836f" }]}>
                    {developerMode ? "وضع المطور مفعّل" : "البيانات الأساسية محمية"}
                  </Text>
                </View>
                <Text style={styles.settingsDescription}>يسمح وضع المطور بتعديل القراءات السابقة، وإدارة المشتركين، وإعادة ضبط جميع البيانات.</Text>
                {developerMode ? (
                  <Pressable style={styles.disableDeveloper} onPress={disableDeveloperMode}>
                    <Text style={styles.disableDeveloperText}>إيقاف وضع المطور</Text>
                  </Pressable>
                ) : (
                  <>
                    <Input
                      label={developerPin ? "أدخل رمز PIN" : "أنشئ رمز PIN من 4 إلى 8 أرقام"}
                      value={pinInput}
                      onChangeText={setPinInput}
                      keyboardType="number-pad"
                      secureTextEntry
                      maxLength={8}
                    />
                    {!developerPin && <Input label="تأكيد رمز PIN" value={pinConfirm} onChangeText={setPinConfirm} keyboardType="number-pad" secureTextEntry maxLength={8} />}
                    <Pressable style={styles.enableDeveloper} onPress={() => void enableDeveloperMode()}>
                      <Text style={styles.primaryText}>{developerPin ? "تفعيل وضع المطور" : "حفظ الرمز وتفعيل وضع المطور"}</Text>
                    </Pressable>
                  </>
                )}
              </Section>
            </ScrollView>
          </SafeAreaView>
        </Modal>

        <ScrollView
          pointerEvents={saving ? "none" : "auto"}
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.eyebrow}>
            إدارة القراءة الشهرية
          </Text>

          <Text style={styles.subtitle}>
            أدخل القراءات الحالية فقط، وسيتم ترحيلها تلقائيًا.
          </Text>

          <Section title="1-  بيانات الدورة">
            <Input
              label="تاريخ القراءة"
              value={state.readingDate}
              onChangeText={readingDate =>
                patch({ readingDate })
              }
            />

            <Input
              label="قراءة الكهرباء السابقة"
              {...electricityPreviousDraft}
              editable={developerMode}
              numeric
            />

            <Input
              label="قراءة الكهرباء الحالية"
              value={String(state.electricityCurrent)}
              numeric
              readingStatus={
                state.electricityCurrent === ""
                  ? undefined
                  : result.electricityUsage < 0
                    ? "negative"
                    : "filled"
              }
              onChangeText={v =>
                patch({
                  electricityCurrent: v
                })
              }
            />

            <View style={styles.inputRow}>
              <View style={styles.flex}>
                <Input
                  label="سعر الكيلو (₪)"
                  value={String(state.electricityPrice)}
                  numeric
                  onChangeText={v =>
                    patch({
                      electricityPrice: v
                    })
                  }
                />
              </View>

              <View style={styles.flex}>
                <Input
                  label="الخصم (₪)"
                  value={String(state.discount)}
                  numeric
                  onChangeText={v =>
                    patch({
                      discount: v
                    })
                  }
                />
              </View>
            </View>
          </Section>

          <View style={styles.cards}>
            <Card
              label="استهلاك الكهرباء"
              value={
                state.electricityCurrent === ""
                  ? "—"
                  : formatNumber(result.electricityUsage)
              }
              unit="كيلو"
            />

            <Card
              label="المبلغ بعد الخصم"
              value={
                state.electricityCurrent === ""
                  ? "—"
                  : formatNumber(result.netCost)
              }
              unit="شيكل"
            />

            <Card
              label="استهلاك المياه"
              value={formatNumber(result.waterUsage, 4)}
              unit="كوب"
              accent
            />

            <Card
              label="سعر الكوب"
              value={
                result.waterUsage > 0
                  ? formatNumber(result.cupPrice, 4)
                  : "—"
              }
              unit="شيكل"
              dark
            />
          </View>

          <Section title="2-  إدارة المشتركين">
            {!developerMode ? (
              <View style={styles.lockedFeature}>
                <Ionicons name="lock-closed-outline" size={21} color="#6d817c" />
                <Text style={styles.lockedFeatureText}>فعّل وضع المطور من الإعدادات لإدارة المشتركين والقراءات السابقة.</Text>
              </View>
            ) : <>
              <Pressable style={styles.manageToggle} onPress={() => setManagingResidents(value => !value)}>
                <Text style={styles.manageToggleText}>{managingResidents ? "إغلاق إدارة المشتركين" : "إضافة أو تعديل أو حذف مشترك"}</Text>
              </Pressable>
            {managingResidents && <>
              <Text style={styles.backupHelp}>التعديلات هنا تبدأ من الدورة الحالية؛ الدورات المحفوظة تبقى كما هي.</Text>
              <Input label="اسم المشترك الجديد" value={newResidentName} onChangeText={setNewResidentName} />
              <Input label="القراءة السابقة" value={newResidentPrevious} numeric onChangeText={setNewResidentPrevious} />
              <Pressable style={styles.backupButton} onPress={addResident}>
                <Text style={styles.primaryText}>إضافة المشترك</Text>
              </Pressable>
              <View style={styles.managementList}>
                {state.residents.map((resident, index) => ({ resident, index })).reverse().map(({ resident, index }) => (
                  <View key={resident.id} style={styles.managementRow}>
                    <View style={styles.moveColumn}>
                      <Pressable accessibilityRole="button" accessibilityLabel={`نقل ${resident.name} للأعلى`} hitSlop={6} disabled={index === state.residents.length - 1} style={index === state.residents.length - 1 && styles.disabledButton} onPress={() => moveResident(resident.id, "up")}>
                        <Ionicons name="chevron-up" size={22} color="#12836f" />
                      </Pressable>
                      <Text style={styles.managementNumber}>{index + 1}</Text>
                      <Pressable accessibilityRole="button" accessibilityLabel={`نقل ${resident.name} للأسفل`} hitSlop={6} disabled={index === 0} style={index === 0 && styles.disabledButton} onPress={() => moveResident(resident.id, "down")}>
                        <Ionicons name="chevron-down" size={22} color="#12836f" />
                      </Pressable>
                    </View>
                    <TextInput
                      style={styles.managementName}
                      value={resident.name}
                      textAlign="right"
                      onChangeText={name => updateResident(resident.id, { name })}
                    />
                    <PreviousReadingInput
                      value={resident.previous}
                      onValue={previous => updateResident(resident.id, { previous })}
                    />
                    <Pressable style={styles.deleteResident} onPress={() => removeResident(resident.id, resident.name)}>
                      <Text style={styles.deleteResidentText}>حذف</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            </>}
            </>}
          </Section>

          <Section title="3-  قراءات المياه">
            <Text style={styles.backupHelp}>
              تم إدخال {result.rows.filter(row => row.hasCurrent).length} من {result.rows.length}
            </Text>
            <Pressable accessibilityRole="button" style={styles.backupButton} onPress={() => setReadingsOpen(true)}>
              <Text style={styles.primaryText}>إدخال قراءات المياه</Text>
            </Pressable>
          </Section>

          <ReadingsScreen
            visible={readingsOpen}
            rows={result.rows}
            warnings={result.warnings.filter(text => text.includes("المياه"))}
            saveMessage={saveMessage}
            onChange={(id, current) => updateResident(id, { current })}
            onClose={() => setReadingsOpen(false)}
          />

          {!!result.warnings.length && (
            <Text style={styles.warning}>
              {result.warnings.join(" ")}
            </Text>
          )}

      {!!saveMessage && (
        <Text style={styles.saveMessage}>
              {saveMessage}
        </Text>
      )}

          <Pressable
            style={styles.primary}
            onPress={savePeriod}
            disabled={saving}
          >
            <Text style={styles.primaryText}>
              {saving ? "جارٍ الحفظ…" : "حفظ الدورة وترحيل القراءات"}
            </Text>
          </Pressable>

          <Section title="4-  الدورات المحفوظة">
            {!state.history.length ? (
              <Text style={styles.muted}>
                لا توجد دورات محفوظة بعد.
              </Text>
            ) : (
              state.history
                .slice()
                .reverse()
                .map(item => (
                  <Pressable
                    key={item.id}
                    style={styles.history}
                    onPress={() => { setEditingPeriod(null); setSelectedPeriodId(item.id); }}
                  >
                    <Text style={styles.bold}>
                      {item.date}
                    </Text>

                    <Text>
                      {formatNumber(item.waterUsage, 4)} كوب
                    </Text>

                    <Text style={styles.money}>
                      {formatNumber(item.netCost)} ₪
                    </Text>
                  </Pressable>
                ))
            )}
          </Section>

          {selectedPeriod && (
            <Section title={`تفاصيل الدورة - ${selectedPeriod.date}`}>
              <View style={styles.exportActions}>
                <Pressable accessibilityRole="button" disabled={!!exporting} style={[styles.exportButton, !!exporting && { opacity: 0.5 }]} onPress={() => handleExport("xlsx")}>
                  <Text style={styles.primaryText}>{exporting === "xlsx" ? "جارٍ التصدير…" : "تصدير Excel"}</Text>
                </Pressable>
                <Pressable accessibilityRole="button" disabled={!!exporting} style={[styles.exportButton, !!exporting && { opacity: 0.5 }]} onPress={() => handleExport("pdf")}>
                  <Text style={styles.primaryText}>{exporting === "pdf" ? "جارٍ التصدير…" : "تصدير PDF"}</Text>
                </Pressable>
              </View>
              {!selectedPeriod.legacy && !editingPeriod && (
                <Pressable style={styles.editPeriodButton} onPress={() => setEditingPeriod(periodToDraft(selectedPeriod))}>
                  <Text style={styles.editPeriodText}>تعديل هذه الدورة</Text>
                </Pressable>
              )}
              {editingPeriod ? (
                <PeriodEditor
                  draft={editingPeriod}
                  onChange={setEditingPeriod}
                  onSave={savePeriodEdit}
                  onCancel={() => setEditingPeriod(null)}
                  saving={saving}
                />
              ) : selectedPeriod.legacy ? <Text style={styles.detailText}>هذه دورة قديمة محفوظة كملخص فقط؛ تفاصيل العدادات غير متاحة. المبلغ: {formatNumber(selectedPeriod.netCost)} ₪، المياه: {formatNumber(selectedPeriod.waterUsage, 4)} كوب.</Text> : <>
              <Text style={styles.detailText}>
                قراءة الكهرباء السابقة:
                {" "}
                {formatNumber(selectedPeriod.electricityPrevious)}
              </Text>

              <Text style={styles.detailText}>
                قراءة الكهرباء الحالية:
                {" "}
                {formatNumber(selectedPeriod.electricityCurrent)}
              </Text>

              <Text style={styles.detailText}>
                استهلاك الكهرباء:
                {" "}
                {formatNumber(selectedPeriod.electricityUsage)}
              </Text>

              <Text style={styles.detailText}>
                سعر الكيلو:
                {" "}
                {formatNumber(selectedPeriod.price)} ₪
              </Text>

              <Text style={styles.detailText}>
                الخصم:
                {" "}
                {formatNumber(selectedPeriod.discount)} ₪
              </Text>

              <Text style={styles.detailText}>
                المبلغ النهائي:
                {" "}
                {formatNumber(selectedPeriod.netCost)} ₪
              </Text>

              <Text style={styles.detailText}>
                استهلاك المياه:
                {" "}
                {formatNumber(selectedPeriod.waterUsage, 4)}
              </Text>

              <Text style={styles.detailText}>
                سعر الكوب:
                {" "}
                {formatNumber(selectedPeriod.cupPrice, 4)} ₪
              </Text>

              <Text style={styles.periodResidentsTitle}>
                السكان
              </Text>

              {selectedPeriod.residents.map((resident, index) => (
                <View
                  key={resident.id}
                  style={styles.periodResident}
                >
                  <Text style={styles.residentName}>
                    {index + 1}. {resident.name}
                  </Text>

                  <Text style={styles.detailText}>
                    السابقة: {formatNumber(resident.previous, 4)}
                  </Text>

                  <Text style={styles.detailText}>
                    الحالية: {formatNumber(resident.current, 4)}
                  </Text>

                  <Text style={styles.detailText}>
                    الاستهلاك: {formatNumber(resident.usage, 4)}
                  </Text>

                  <Text style={styles.money}>
                    المبلغ: {formatNumber(resident.amount)} ₪
                  </Text>
                </View>
              ))}

              </>}
              <Pressable
                style={styles.closeDetails}
                onPress={() => { setEditingPeriod(null); setSelectedPeriodId(null); }}
              >
                <Text style={styles.closeDetailsText}>
                  إغلاق التفاصيل
                </Text>
              </Pressable>
            </Section>
          )}

          <Section title="النسخ الاحتياطي">
            <Text style={styles.backupHelp}>احفظ نسخة كاملة خارج التطبيق. الاسترجاع يستبدل القراءات الحالية وجميع الدورات المحفوظة.</Text>
            <View style={styles.backupActions}>
              <Pressable disabled={!!backupBusy || saving} style={[styles.backupButton, (!!backupBusy || saving) && styles.disabledButton]} onPress={exportBackup}>
                <Text style={styles.primaryText}>{backupBusy === "export" ? "جارٍ الإنشاء…" : "حفظ نسخة احتياطية"}</Text>
              </Pressable>
              <Pressable disabled={!!backupBusy || saving} style={[styles.restoreButton, (!!backupBusy || saving) && styles.disabledButton]} onPress={importBackup}>
                <Text style={styles.restoreButtonText}>{backupBusy === "import" ? "جارٍ القراءة…" : "استرجاع نسخة"}</Text>
              </Pressable>
            </View>
          </Section>

          {developerMode ? <Pressable
            style={styles.reset}
            onPress={() =>
              Alert.alert(
                "إعادة ضبط",
                "حذف جميع البيانات المحلية؟",
                [
                  {
                    text: "إلغاء",
                    style: "cancel"
                  },
                  {
                    text: "حذف",
                    style: "destructive",
                    onPress: async () => {
                      if (locked.current) return;
                      locked.current = true;
                      setSaving(true);
                      try { await setState(createInitialState()); setSelectedPeriodId(null); setSaveMessage(null); }
                      catch { setSaveMessage("تعذر إعادة الضبط؛ البيانات لم تتغير."); }
                      finally { locked.current = false; setSaving(false); }
                    }
                  }
                ]
              )
            }
          >
            <Text style={styles.resetText}>
              إعادة ضبط جميع البيانات
            </Text>
          </Pressable> : (
            <Text style={styles.resetLocked}>إعادة ضبط جميع البيانات متاحة فقط في وضع المطور.</Text>
          )}
        </ScrollView>
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

// Keeps the typed text while editing, so "203." is not rewritten to "203".
function useNumberDraft(value: number, onValue: (value: number) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  return {
    value: draft !== null && (numberValue(draft) === value || Number.isNaN(numberValue(draft))) ? draft : String(value),
    onChangeText: (text: string) => {
      setDraft(text);
      const parsed = numberValue(text);
      if (Number.isFinite(parsed)) onValue(parsed);
    },
    onBlur: () => setDraft(null)
  };
}

function PreviousReadingInput({ value, onValue }: { value: number; onValue: (value: number) => void }) {
  const draft = useNumberDraft(value, onValue);
  return <TextInput style={styles.managementPrevious} keyboardType="decimal-pad" placeholder="السابقة" {...draft} />;
}

function Section({
  title,
  children
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.panel}>
      <Text style={styles.sectionTitle}>
        {title}
      </Text>

      {children}
    </View>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.infoRow}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue}>{value}</Text>
    </View>
  );
}

function Input({
  label,
  numeric,
  readingStatus,
  ...props
}: {
  label: string;
  numeric?: boolean;
  readingStatus?: "filled" | "negative";
} & React.ComponentProps<typeof TextInput>) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>
        {label}
      </Text>

      <TextInput
        style={[
          styles.input,
          props.editable === false && styles.readonly,
          readingStatus === "filled" && styles.readingFilled,
          readingStatus === "negative" && styles.readingNegative
        ]}
        textAlign="right"
        keyboardType={
          numeric ? "decimal-pad" : "default"
        }
        {...props}
      />
    </View>
  );
}

function PeriodEditor({
  draft,
  onChange,
  onSave,
  onCancel,
  saving
}: {
  draft: PeriodEditDraft;
  onChange: (draft: PeriodEditDraft) => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
}) {
  const patchDraft = (values: Partial<PeriodEditDraft>) => onChange({ ...draft, ...values });
  const patchResident = (id: number, values: object) => patchDraft({
    residents: draft.residents.map(row => row.id === id ? { ...row, ...values } : row)
  });

  return (
    <View style={styles.periodEditor}>
      <Text style={styles.editorHelp}>عدّل البيانات ثم احفظ؛ سيتم حساب الاستهلاك والمبالغ من جديد. لن تتغير الدورة الحالية.</Text>
      <Input label="تاريخ الدورة" value={draft.date} onChangeText={date => patchDraft({ date })} />
      <Input label="قراءة الكهرباء السابقة" value={draft.electricityPrevious} numeric onChangeText={electricityPrevious => patchDraft({ electricityPrevious })} />
      <Input label="قراءة الكهرباء الحالية" value={draft.electricityCurrent} numeric onChangeText={electricityCurrent => patchDraft({ electricityCurrent })} />
      <View style={styles.inputRow}>
        <View style={styles.flex}><Input label="سعر الكيلو (₪)" value={draft.price} numeric onChangeText={price => patchDraft({ price })} /></View>
        <View style={styles.flex}><Input label="الخصم (₪)" value={draft.discount} numeric onChangeText={discount => patchDraft({ discount })} /></View>
      </View>
      <Text style={styles.periodResidentsTitle}>قراءات المشتركين</Text>
      {draft.residents.map((resident, index) => (
        <View key={resident.id} style={styles.editResident}>
          <Text style={styles.residentName}>{index + 1}. {resident.name}</Text>
          <TextInput style={styles.editNameInput} value={resident.name} textAlign="right" onChangeText={name => patchResident(resident.id, { name })} />
          <View style={styles.inputRow}>
            <View style={styles.flex}><Input label="السابقة" value={resident.previous} numeric onChangeText={previous => patchResident(resident.id, { previous })} /></View>
            <View style={styles.flex}><Input label="الحالية" value={resident.current} numeric onChangeText={current => patchResident(resident.id, { current })} /></View>
          </View>
        </View>
      ))}
      <View style={styles.editorActions}>
        <Pressable disabled={saving} style={styles.saveEditButton} onPress={onSave}>
          <Text style={styles.primaryText}>{saving ? "جارٍ الحفظ…" : "حفظ التعديلات"}</Text>
        </Pressable>
        <Pressable disabled={saving} style={styles.cancelEditButton} onPress={onCancel}>
          <Text style={styles.closeDetailsText}>إلغاء</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Card({
  label,
  value,
  unit,
  accent,
  dark
}: {
  label: string;
  value: string;
  unit: string;
  accent?: boolean;
  dark?: boolean;
}) {
  return (
    <View
      style={[
        styles.card,
        accent && styles.accent,
        dark && styles.dark
      ]}
    >
      <Text
        style={[
          styles.cardLabel,
          dark && styles.darkMuted
        ]}
      >
        {label}
      </Text>

      <Text
        style={[
          styles.cardValue,
          dark && styles.white
        ]}
      >
        {value}
      </Text>

      <Text
        style={[
          styles.cardLabel,
          dark && styles.darkMuted
        ]}
      >
        {unit}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  settingsSafe: { flex: 1, backgroundColor: "#f3f7f6" },
  settingsHeader: { height: 64, backgroundColor: "#fff", borderBottomColor: "#dbe7e3", borderBottomWidth: 1, flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16 },
  settingsClose: { width: 42, height: 42, borderRadius: 21, backgroundColor: "#edf2f0", alignItems: "center", justifyContent: "center" },
  settingsTitle: { color: "#17332d", fontSize: 20, fontWeight: "900" },
  settingsContent: { padding: 18, paddingBottom: 40 },
  settingsDescription: { color: "#576e67", textAlign: "right", lineHeight: 21, marginTop: 12 },
  infoRow: { flexDirection: "row-reverse", justifyContent: "space-between", gap: 12, paddingVertical: 11, borderBottomColor: "#e4ece9", borderBottomWidth: 1 },
  infoLabel: { color: "#6d817c", fontWeight: "700" },
  infoValue: { color: "#17332d", fontWeight: "800", flex: 1, textAlign: "left" },
  developerStatus: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 11, padding: 13 },
  developerOn: { backgroundColor: "#e7f6f1", borderColor: "#12836f", borderWidth: 1 },
  developerOff: { backgroundColor: "#edf2f0", borderColor: "#dbe7e3", borderWidth: 1 },
  developerStatusText: { color: "#6d817c", fontWeight: "900" },
  enableDeveloper: { backgroundColor: "#12836f", borderRadius: 10, padding: 13 },
  disableDeveloper: { backgroundColor: "#fdeaea", borderColor: "#d98b8b", borderWidth: 1, borderRadius: 10, padding: 13, marginTop: 16 },
  disableDeveloperText: { color: "#a52f2f", fontWeight: "900", textAlign: "center" },
  lockedFeature: { flexDirection: "row-reverse", alignItems: "center", gap: 10, backgroundColor: "#edf2f0", borderRadius: 10, padding: 13 },
  lockedFeatureText: { color: "#576e67", textAlign: "right", flex: 1, lineHeight: 20 },
  managementPrevious: { width: 82, borderColor: "#dbe7e3", borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 8, color: "#17332d", textAlign: "center" },
  resetLocked: { color: "#6d817c", textAlign: "center", padding: 14 },
  manageToggle: { backgroundColor: "#edf5f2", borderColor: "#12836f", borderWidth: 1, borderRadius: 10, padding: 12 },
  manageToggleText: { color: "#12836f", fontWeight: "900", textAlign: "center" },
  managementList: { marginTop: 14 },
  managementRow: { flexDirection: "row-reverse", alignItems: "center", gap: 8, borderTopColor: "#e4ece9", borderTopWidth: 1, paddingVertical: 9 },
  moveColumn: { width: 32, alignItems: "center", gap: 4 },
  managementNumber: { color: "#6d817c", textAlign: "center" },
  managementName: { flex: 1, borderColor: "#dbe7e3", borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, color: "#17332d" },
  deleteResident: { backgroundColor: "#fdeaea", borderRadius: 8, paddingHorizontal: 11, paddingVertical: 9 },
  deleteResidentText: { color: "#a52f2f", fontWeight: "800" },
  editPeriodButton: { backgroundColor: "#fff7df", borderColor: "#e1c66c", borderWidth: 1, borderRadius: 10, padding: 12, marginBottom: 14 },
  editPeriodText: { color: "#6d5310", fontWeight: "900", textAlign: "center" },
  periodEditor: { borderTopColor: "#dbe7e3", borderTopWidth: 1, paddingTop: 14 },
  editorHelp: { color: "#576e67", textAlign: "right", lineHeight: 21, marginBottom: 12 },
  editResident: { borderTopColor: "#e4ece9", borderTopWidth: 1, paddingTop: 12 },
  editNameInput: { borderColor: "#dbe7e3", borderWidth: 1, borderRadius: 9, padding: 9, marginVertical: 8, color: "#17332d" },
  editorActions: { gap: 10, marginTop: 10 },
  saveEditButton: { backgroundColor: "#12836f", borderRadius: 10, padding: 13 },
  cancelEditButton: { backgroundColor: "#edf2f0", borderRadius: 10, padding: 13 },
  backupHelp: { color: "#576e67", textAlign: "right", lineHeight: 21, marginBottom: 12 },
  backupActions: { gap: 10 },
  backupButton: { backgroundColor: "#12836f", borderRadius: 10, padding: 13 },
  restoreButton: { backgroundColor: "#edf5f2", borderColor: "#12836f", borderWidth: 1, borderRadius: 10, padding: 13 },
  restoreButtonText: { color: "#12836f", fontWeight: "900", textAlign: "center" },
  disabledButton: { opacity: 0.5 },
  exportActions: { flexDirection: "row-reverse", gap: 10, marginBottom: 16 },
  exportButton: { flex: 1, backgroundColor: "#12836f", borderRadius: 10, padding: 12 },
  safe: {
    flex: 1,
    backgroundColor: "#f3f7f6"
  },

saveMessage: {
  backgroundColor: "#e3f4ef",
  color: "#17332d",
  borderColor: "#b9ddd3",
  borderWidth: 1,
  borderRadius: 10,
  padding: 12,
  marginBottom: 12,
  textAlign: "right",
  fontWeight: "700"
},

header: {
  height: 64,
  backgroundColor: "#17332d",
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "space-between",
  paddingHorizontal: 16,
  borderBottomLeftRadius: 18,
  borderBottomRightRadius: 18
},

headerCenter: {
  flexDirection: "row-reverse",
  alignItems: "center",
  gap: 8
},

headerTitle: {
  color: "#fff",
  fontSize: 19,
  fontWeight: "900"
},

headerSide: {
  width: 42,
  alignItems: "center"
},

headerButton: {
  width: 38,
  height: 38,
  borderRadius: 19,
  alignItems: "center",
  justifyContent: "center",
  backgroundColor: "rgba(255,255,255,0.12)"
},

detailText: {
  textAlign: "right",
  color: "#45615a",
  marginBottom: 7
},

periodResidentsTitle: {
  fontSize: 17,
  fontWeight: "900",
  color: "#17332d",
  textAlign: "right",
  marginTop: 18,
  marginBottom: 8
},

periodResident: {
  borderTopWidth: 1,
  borderTopColor: "#e4ece9",
  paddingVertical: 12
},

closeDetails: {
  backgroundColor: "#edf2f0",
  borderRadius: 10,
  padding: 12,
  marginTop: 14
},

closeDetailsText: {
  textAlign: "center",
  fontWeight: "800",
  color: "#17332d"
},

  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center"
  },

  container: {
    padding: 18,
    paddingBottom: 50
  },

  eyebrow: {
    color: "#12836f",
    fontWeight: "800",
    textAlign: "right"
  },

  title: {
    fontSize: 34,
    fontWeight: "900",
    color: "#17332d",
    textAlign: "right",
    marginTop: 4
  },

  subtitle: {
    color: "#6d817c",
    textAlign: "right",
    marginTop: 6,
    marginBottom: 18
  },

  panel: {
    backgroundColor: "#fff",
    borderColor: "#dbe7e3",
    borderWidth: 1,
    borderRadius: 18,
    padding: 16,
    marginBottom: 14
  },

  sectionTitle: {
    fontSize: 18,
    fontWeight: "800",
    color: "#17332d",
    textAlign: "right",
    marginBottom: 13
  },

  field: {
    marginBottom: 11
  },

  label: {
    color: "#45615a",
    fontWeight: "700",
    textAlign: "right",
    fontSize: 13,
    marginBottom: 6
  },

  input: {
    borderColor: "#dbe7e3",
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: "#17332d",
    backgroundColor: "#fbfdfc"
  },

  readonly: {
    backgroundColor: "#edf2f0",
    color: "#687b76"
  },

  inputRow: {
    flexDirection: "row-reverse",
    gap: 10
  },

  flex: {
    flex: 1
  },

  cards: {
    flexDirection: "row-reverse",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 14
  },

  card: {
    width: "48%",
    backgroundColor: "#fff",
    borderColor: "#dbe7e3",
    borderWidth: 1,
    borderRadius: 16,
    padding: 15
  },

  accent: {
    backgroundColor: "#d9f1ec"
  },

  dark: {
    backgroundColor: "#17332d",
    borderColor: "#17332d"
  },

  cardLabel: {
    color: "#6d817c",
    textAlign: "right"
  },

  cardValue: {
    fontSize: 23,
    fontWeight: "900",
    color: "#17332d",
    textAlign: "right",
    marginVertical: 4
  },

  white: {
    color: "#fff"
  },

  darkMuted: {
    color: "#c4d8d3"
  },

  residentName: {
    fontWeight: "800",
    color: "#17332d",
    textAlign: "right",
    flex: 1
  },

  readingFilled: {
    backgroundColor: "#e7f6f1",
    borderColor: "#12836f",
    borderWidth: 2
  },

  readingNegative: {
    backgroundColor: "#fdeaea",
    borderColor: "#c83c3c",
    color: "#8f1f1f",
    borderWidth: 2
  },

  bold: {
    fontWeight: "800"
  },

  money: {
    fontWeight: "900",
    color: "#12836f"
  },

  warning: {
    backgroundColor: "#fff4d8",
    borderColor: "#efd38b",
    borderWidth: 1,
    color: "#6d5310",
    padding: 13,
    borderRadius: 12,
    textAlign: "right",
    marginBottom: 12
  },

  primary: {
    backgroundColor: "#12836f",
    borderRadius: 12,
    padding: 15,
    marginBottom: 14
  },

  primaryText: {
    color: "#fff",
    fontWeight: "900",
    textAlign: "center",
    fontSize: 16
  },

  history: {
    flexDirection: "row-reverse",
    justifyContent: "space-between",
    paddingVertical: 10,
    borderTopColor: "#e4ece9",
    borderTopWidth: 1
  },

  muted: {
    color: "#6d817c",
    textAlign: "right"
  },

  reset: {
    padding: 14
  },

  resetText: {
    color: "#b33a3a",
    fontWeight: "700",
    textAlign: "center"
  }
});
