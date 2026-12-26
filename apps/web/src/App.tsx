import { useMemo, useRef, useState } from "react";
import {
  AppState,
  PeriodSummary,
  calculate,
  canClosePeriod,
  closePeriod,
  createInitialState,
  formatNumber,
  numberValue,
  restoreState,
  updateSavedPeriod
} from "@water-meter/core";
import * as XLSX from "xlsx";
import { buildPeriodWorkbook, periodPdfHtml } from "../../mobile/exportModel";
import { createBackup, parseBackup } from "../../mobile/backupModel";

const STORAGE_KEY = "water-meter-react-v1";
let loadFailed = false;

function load(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? restoreState(raw) : createInitialState();
  } catch {
    loadFailed = true;
    return createInitialState();
  }
}

type EditDraft = {
  date: string;
  electricityPrevious: string;
  electricityCurrent: string;
  price: string;
  discount: string;
  residents: Array<{ id: number; name: string; previous: string; current: string }>;
};

const toDraft = (period: PeriodSummary): EditDraft => ({
  date: period.date,
  electricityPrevious: String(period.electricityPrevious),
  electricityCurrent: String(period.electricityCurrent),
  price: String(period.price),
  discount: String(period.discount),
  residents: period.residents.map(row => ({
    id: row.id,
    name: row.name,
    previous: String(row.previous),
    current: String(row.current)
  }))
});

const download = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
};

export default function App() {
  const [state, setStateValue] = useState<AppState>(load);
  const [message, setMessage] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);
  const restoreInput = useRef<HTMLInputElement>(null);
  const result = useMemo(() => calculate(state), [state]);
  const selected = state.history.find(item => item.id === selectedId) ?? null;

  const setState = (next: AppState) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setStateValue(next);
  };

  const patch = (values: Partial<AppState>) => {
    const next = { ...state, ...values };
    setStateValue(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setMessage("");
    } catch {
      setMessage("تعذر حفظ المسودة؛ لا تغلق الصفحة وأعد المحاولة.");
    }
  };

  const updateResident = (id: number, values: object) =>
    patch({ residents: state.residents.map(row => row.id === id ? { ...row, ...values } : row) });

  const addResident = () => {
    const id = Math.max(0, ...state.residents.map(row => row.id)) + 1;
    patch({ residents: [...state.residents, { id, name: "مشترك جديد", previous: 0, current: "" }] });
  };

  const removeResident = (id: number, name: string) => {
    if (state.residents.length === 1) return alert("يجب أن يبقى مشترك واحد على الأقل.");
    if (confirm(`حذف ${name} من الدورة الحالية والقادمة؟ الدورات القديمة لن تتغير.`)) {
      patch({ residents: state.residents.filter(item => item.id !== id) });
    }
  };

  const reset = () => {
    if (!confirm("حذف جميع البيانات المحلية؟")) return;
    try {
      setState(createInitialState());
      setSelectedId(null);
      setMessage("");
    } catch {
      setMessage("تعذر إعادة الضبط؛ البيانات لم تتغير.");
    }
  };

  const savePeriod = () => {
    const error = canClosePeriod(state, result);
    if (error) return setMessage(error);
    if (!confirm("حفظ الدورة وترحيل القراءات الحالية؟")) return;
    try {
      setState(closePeriod(state, result));
      setMessage("تم حفظ الدورة وترحيل القراءات بنجاح.");
    } catch {
      setMessage("تعذر الحفظ؛ القراءات لم تُرحّل.");
    }
  };

  const exportExcel = (period: PeriodSummary) => {
    XLSX.writeFile(buildPeriodWorkbook(period), `water-period-${period.date}.xlsx`);
  };

  const exportPdf = (period: PeriodSummary) => {
    const popup = window.open("", "_blank");
    if (!popup) return alert("اسمح بالنوافذ المنبثقة لتصدير PDF.");
    popup.document.open();
    popup.document.write(periodPdfHtml(period));
    popup.document.close();
    setTimeout(() => popup.print(), 500);
  };

  const saveBackup = () => {
    download(new Blob([createBackup(state)], { type: "application/json;charset=utf-8" }), `water-meter-backup-${new Date().toISOString().slice(0, 10)}.json`);
  };

  const restoreBackup = async (file?: File) => {
    if (!file) return;
    try {
      const restored = parseBackup(await file.text());
      if (!confirm("سيتم استبدال المسودة والسجل بالكامل بالنسخة المختارة. متابعة؟")) return;
      setState(restored);
      setSelectedId(null);
      setMessage("تم استرجاع النسخة الاحتياطية بنجاح.");
    } catch (error) {
      alert(error instanceof Error ? error.message : "تعذر قراءة النسخة الاحتياطية.");
    } finally {
      if (restoreInput.current) restoreInput.current.value = "";
    }
  };

  const saveEdit = () => {
    if (!selected || !editDraft) return;
    const candidate: PeriodSummary = {
      ...selected,
      date: editDraft.date,
      electricityPrevious: numberValue(editDraft.electricityPrevious),
      electricityCurrent: numberValue(editDraft.electricityCurrent),
      price: numberValue(editDraft.price),
      discount: numberValue(editDraft.discount),
      residents: editDraft.residents.map(row => ({
        id: row.id,
        name: row.name.trim(),
        previous: numberValue(row.previous),
        current: numberValue(row.current),
        usage: 0,
        amount: 0
      }))
    };
    try {
      setState(updateSavedPeriod(state, candidate));
      setEditDraft(null);
      setMessage("تم تعديل الدورة وإعادة حسابها.");
    } catch (error) {
      alert(error instanceof Error ? error.message : "تعذر حفظ التعديل.");
    }
  };

  if (loadFailed) return <main className="shell">تعذر قراءة البيانات المحفوظة. لم نغيّرها. أعد تحميل الصفحة للمحاولة مجددًا.</main>;

  return <main className="shell">
    <header className="hero">
      <div><p className="eyebrow">إدارة القراءة الشهرية</p><h1>حاسبة توزيع المياه</h1><p>أدخل القراءات الحالية فقط، وسيتم حفظ السابقة وترحيلها تلقائيًا.</p></div>
      <div className="heroActions"><button className="secondary" onClick={saveBackup}>نسخة احتياطية</button><button className="secondary" onClick={() => restoreInput.current?.click()}>استرجاع نسخة</button><button className="danger" onClick={reset}>إعادة ضبط</button></div>
      <input ref={restoreInput} className="hidden" type="file" accept=".json,application/json" onChange={event => void restoreBackup(event.target.files?.[0])}/>
    </header>

    <section className="panel"><Heading number="1" title="بيانات الدورة"/><div className="fields">
      <Field label="تاريخ القراءة"><input type="date" value={state.readingDate} onChange={e => patch({ readingDate: e.target.value })}/></Field>
      <Field label="قراءة الكهرباء السابقة"><input className="numeric" inputMode="decimal" value={state.electricityPrevious} onChange={e => { const value = numberValue(e.target.value); if (Number.isFinite(value)) patch({ electricityPrevious: value }); }}/></Field>
      <Field label="قراءة الكهرباء الحالية"><input className={state.electricityCurrent !== "" ? result.electricityUsage < 0 ? "reading negative" : "reading filled" : ""} inputMode="decimal" value={state.electricityCurrent} onChange={e => patch({ electricityCurrent: e.target.value })}/></Field>
      <Field label="سعر الكيلو (₪)"><input inputMode="decimal" value={state.electricityPrice} onChange={e => patch({ electricityPrice: e.target.value })}/></Field>
      <Field label="الخصم (₪)"><input inputMode="decimal" value={state.discount} onChange={e => patch({ discount: e.target.value })}/></Field>
    </div></section>

    <section className="cards">
      <Card label="استهلاك الكهرباء" value={state.electricityCurrent === "" ? "—" : formatNumber(result.electricityUsage)} unit="كيلو"/>
      <Card label="المبلغ بعد الخصم" value={state.electricityCurrent === "" ? "—" : formatNumber(result.netCost)} unit="شيكل"/>
      <Card label="استهلاك المياه" value={formatNumber(result.waterUsage, 4)} unit="كوب" accent/>
      <Card label="سعر كوب الماء" value={result.waterUsage > 0 ? formatNumber(result.cupPrice, 4) : "—"} unit="شيكل" dark/>
    </section>

    <section className="panel"><Heading number="2" title="إدارة المشتركين وقراءات المياه"><button className="soft" onClick={addResident}>+ إضافة مشترك</button></Heading>
      <div className="tableWrap"><table><thead><tr><th>#</th><th>الاسم</th><th>السابقة</th><th>الحالية</th><th>الاستهلاك</th><th>المبلغ</th><th/></tr></thead><tbody>
        {result.rows.map((row, index) => <tr key={row.id}>
          <td>{index + 1}</td>
          <td><input value={row.name} onChange={e => updateResident(row.id, { name: e.target.value })}/></td>
          <td><input className="numeric" inputMode="decimal" value={row.previous} onChange={e => { const previous = numberValue(e.target.value); if (Number.isFinite(previous)) updateResident(row.id, { previous }); }}/></td>
          <td><input className={`numeric ${row.hasCurrent ? row.usage < 0 ? "reading negative" : "reading filled" : ""}`} inputMode="decimal" value={row.current} onChange={e => updateResident(row.id, { current: e.target.value })}/></td>
          <td className="numeric">{row.hasCurrent ? formatNumber(row.usage, 4) : "—"}</td>
          <td className="numeric">{row.hasCurrent ? formatNumber(row.amount) : "—"}</td>
          <td><button className="remove" onClick={() => removeResident(row.id, row.name)}>×</button></td>
        </tr>)}
      </tbody><tfoot><tr><td colSpan={4}>الإجمالي</td><td>{formatNumber(result.waterUsage, 4)}</td><td>{formatNumber(result.netCost)}</td><td/></tr></tfoot></table></div>
    </section>

    {(message || result.warnings.length > 0) && <p className={message.startsWith("تم") ? "success notice" : "warning notice"}>{message || result.warnings.join(" ")}</p>}
    <div className="actions"><button className="primary" onClick={savePeriod}>حفظ الدورة وترحيل القراءات</button><button className="secondary" onClick={() => window.print()}>طباعة المسودة</button></div>

    <section className="panel history"><Heading number="3" title="الدورات المحفوظة"/>
      {!state.history.length ? <p className="muted">لا توجد دورات محفوظة بعد.</p> : state.history.slice().reverse().map(item =>
        <button className="historyRow" key={item.id} onClick={() => { setEditDraft(null); setSelectedId(item.id); }}>
          <b>{item.date}</b><span>{formatNumber(item.electricityUsage)} كيلو كهرباء</span><span>{formatNumber(item.waterUsage, 4)} كوب ماء</span><strong>{formatNumber(item.netCost)} ₪</strong>
        </button>)}
    </section>

    {selected && <dialog open className="periodDialog">
      <div className="dialogHeader"><h2>تفاصيل الدورة — {selected.date}</h2><button className="remove" onClick={() => { setSelectedId(null); setEditDraft(null); }}>×</button></div>
      <div className="dialogActions"><button className="primary" onClick={() => exportExcel(selected)}>تصدير Excel</button><button className="primary" onClick={() => exportPdf(selected)}>تصدير PDF</button>{!selected.legacy && !editDraft && <button className="secondary" onClick={() => setEditDraft(toDraft(selected))}>تعديل الدورة</button>}</div>
      {editDraft ? <PeriodEditor draft={editDraft} setDraft={setEditDraft} save={saveEdit} cancel={() => setEditDraft(null)}/> : <PeriodDetails period={selected}/>}
    </dialog>}
  </main>;
}

function Heading({ number, title, children }: { number: string; title: string; children?: React.ReactNode }) {
  return <div className="heading"><span>{number}</span><h2>{title}</h2>{children}</div>;
}

function PeriodDetails({ period }: { period: PeriodSummary }) {
  if (period.legacy) return <p>هذه دورة قديمة محفوظة كملخص فقط. المبلغ: {formatNumber(period.netCost)} ₪، المياه: {formatNumber(period.waterUsage, 4)} كوب.</p>;
  return <><div className="detailGrid">
    <Info label="الكهرباء السابقة" value={formatNumber(period.electricityPrevious)}/>
    <Info label="الكهرباء الحالية" value={formatNumber(period.electricityCurrent)}/>
    <Info label="استهلاك الكهرباء" value={formatNumber(period.electricityUsage)}/>
    <Info label="سعر الكيلو" value={`${formatNumber(period.price)} ₪`}/>
    <Info label="الخصم" value={`${formatNumber(period.discount)} ₪`}/>
    <Info label="المبلغ النهائي" value={`${formatNumber(period.netCost)} ₪`}/>
    <Info label="استهلاك المياه" value={formatNumber(period.waterUsage, 4)}/>
    <Info label="سعر الكوب" value={`${formatNumber(period.cupPrice, 4)} ₪`}/>
  </div><div className="tableWrap"><table><thead><tr><th>#</th><th>الاسم</th><th>السابقة</th><th>الحالية</th><th>الاستهلاك</th><th>المبلغ</th></tr></thead><tbody>
    {period.residents.map((row, index) => <tr key={row.id}><td>{index + 1}</td><td>{row.name}</td><td>{formatNumber(row.previous, 4)}</td><td>{formatNumber(row.current, 4)}</td><td>{formatNumber(row.usage, 4)}</td><td>{formatNumber(row.amount)} ₪</td></tr>)}
  </tbody></table></div></>;
}

function PeriodEditor({ draft, setDraft, save, cancel }: { draft: EditDraft; setDraft: (draft: EditDraft) => void; save: () => void; cancel: () => void }) {
  const patch = (values: Partial<EditDraft>) => setDraft({ ...draft, ...values });
  const updateRow = (id: number, values: object) => patch({ residents: draft.residents.map(row => row.id === id ? { ...row, ...values } : row) });
  return <div className="editor">
    <p className="muted">سيعاد حساب الدورة فقط، ولن تتغير مسودة الدورة الحالية.</p>
    <div className="fields editFields">
      <Field label="التاريخ"><input type="date" value={draft.date} onChange={e => patch({ date: e.target.value })}/></Field>
      <Field label="الكهرباء السابقة"><input inputMode="decimal" value={draft.electricityPrevious} onChange={e => patch({ electricityPrevious: e.target.value })}/></Field>
      <Field label="الكهرباء الحالية"><input inputMode="decimal" value={draft.electricityCurrent} onChange={e => patch({ electricityCurrent: e.target.value })}/></Field>
      <Field label="سعر الكيلو"><input inputMode="decimal" value={draft.price} onChange={e => patch({ price: e.target.value })}/></Field>
      <Field label="الخصم"><input inputMode="decimal" value={draft.discount} onChange={e => patch({ discount: e.target.value })}/></Field>
    </div>
    <div className="tableWrap"><table><thead><tr><th>#</th><th>الاسم</th><th>السابقة</th><th>الحالية</th></tr></thead><tbody>{draft.residents.map((row, index) =>
      <tr key={row.id}><td>{index + 1}</td><td><input value={row.name} onChange={e => updateRow(row.id, { name: e.target.value })}/></td><td><input inputMode="decimal" value={row.previous} onChange={e => updateRow(row.id, { previous: e.target.value })}/></td><td><input inputMode="decimal" value={row.current} onChange={e => updateRow(row.id, { current: e.target.value })}/></td></tr>)}</tbody></table></div>
    <div className="dialogActions"><button className="primary" onClick={save}>حفظ التعديلات</button><button className="secondary" onClick={cancel}>إلغاء</button></div>
  </div>;
}

function Info({ label, value }: { label: string; value: string }) { return <div className="info"><span>{label}</span><strong>{value}</strong></div>; }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label>{label}{children}</label>; }
function Card({ label, value, unit, accent, dark }: { label: string; value: string; unit: string; accent?: boolean; dark?: boolean }) {
  return <article className={`card ${accent ? "accent" : ""} ${dark ? "dark" : ""}`}><span>{label}</span><strong>{value}</strong><small>{unit}</small></article>;
}
