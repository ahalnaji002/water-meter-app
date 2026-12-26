export type NumericInput = number | string;

export interface Resident {
  id: number;
  name: string;
  previous: number;
  current: NumericInput;
}

export interface PeriodResident {
  id: number;
  name: string;
  previous: number;
  current: number;
  usage: number;
  amount: number;
}

export interface PeriodSummary {
  legacy?: boolean;
  id: string;
  date: string;

  electricityPrevious: number;
  electricityCurrent: number;
  electricityUsage: number;

  price: number;
  discount: number;
  grossCost: number;
  netCost: number;

  waterUsage: number;
  cupPrice: number;

  residents: PeriodResident[];
}

export interface AppState {
  readingDate: string;
  electricityPrevious: number;
  electricityCurrent: NumericInput;
  electricityPrice: NumericInput;
  discount: NumericInput;
  residents: Resident[];
  history: PeriodSummary[];
}

export interface CalculatedResident extends Resident {
  hasCurrent: boolean;
  usage: number;
  amount: number;
}

export interface CalculationResult {
  electricityUsage: number;
  grossCost: number;
  netCost: number;
  waterUsage: number;
  cupPrice: number;
  rows: CalculatedResident[];
  warnings: string[];
}

const seedData: Array<[string, number]> = [
  ["د.يوسف المنسي", 270.0924], ["د.محمد شحتو", 258.5], ["أبو محمود أبو مذكور", 202.3],
  ["أبو حافظ الريس", 134.5], ["محمود حرب", 189.5], ["أحمد الناجي", 277],
  ["مجد الديراوي", 269], ["فادي عبيد", 174.7], ["أبو يوسف الهنداوي", 257.8],
  ["أبو عبد الله علي حسن", 91.5], ["م.جهاد حلس", 199.6], ["برهان الحلبي", 202.5],
  ["لؤي المدهون", 263], ["أبو أحمد الريس", 151.5], ["النعسان (معروف)", 114.9],
  ["أبو طارق جاد الله", 168], ["أبو جهاد حلس", 187], ["أبو ياسين الريس", 157.1],
  ["د.وائل بدير", 200.6], ["الغزالي", 25.4], ["أبو ساجد المصري", 401.6],
  ["م.ناصر العيلة", 150.2], ["د.أحمد السموني", 38], ["أبو مروان دغمش", 260.2],
  ["أبو محمد يونس", 90], ["محمد الخواص", 485]
];

export const today = () => {
         const now = new Date();

         const year = now.getFullYear();
         const month = String(now.getMonth() + 1).padStart(2, "0");
         const day = String(now.getDate()).padStart(2, "0");

         return `${year}-${month}-${day}`;
       };

export const numberValue = (value: NumericInput) => {
  const text = String(value).trim().replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632)).replace(/٫/g, ".");
  return /^(?:\d+\.?\d*|\.\d+)$/.test(text) && Number.isFinite(Number(text)) ? Number(text) : NaN;
};

const roundMoney = (value: number) =>
  Math.round((value + Number.EPSILON) * 100) / 100;

export function createInitialState(): AppState {
  return {
    readingDate: today(),
    electricityPrevious: 3785,
    electricityCurrent: "",
    electricityPrice: 33,
    discount: 0,
    residents: seedData.map(([name, previous], index) => ({ id: index + 1, name, previous, current: "" })),
    history: []
  };
}

export function calculate(state: AppState): CalculationResult {
  const electricityUsage =
    numberValue(state.electricityCurrent) - state.electricityPrevious;

  const grossCost =
    electricityUsage * numberValue(state.electricityPrice);

  const netCost =
    grossCost - numberValue(state.discount);

  const rows: CalculatedResident[] =
    state.residents.map(resident => {
      const hasCurrent =
        resident.current !== "";

      const usage = hasCurrent
        ? numberValue(resident.current) - resident.previous
        : 0;

      return {
        ...resident,
        hasCurrent,
        usage,
        amount: 0
      };
    });

  const waterUsage = rows.reduce(
    (sum, row) => sum + row.usage,
    0
  );

  const cupPrice =
    waterUsage > 0
      ? netCost / waterUsage
      : 0;

  rows.forEach(row => {
    row.amount = roundMoney(row.usage * cupPrice);
  });

  const distributedTotal = roundMoney(
    rows.reduce(
      (sum, row) => sum + row.amount,
      0
    )
  );

  const difference = roundMoney(
    netCost - distributedTotal
  );

  if (difference !== 0) {
    const lastIndex = [...rows]
      .map((row, index) => ({
        row,
        index
      }))
      .reverse()
      .find(item =>
        item.row.hasCurrent &&
        item.row.usage > 0
      )?.index;

    if (lastIndex !== undefined) {
      rows[lastIndex].amount = roundMoney(
        rows[lastIndex].amount + difference
      );
    }
  }

  const warnings: string[] = [];
  if (!(numberValue(state.electricityPrice) > 0)) warnings.push("أدخل سعر كيلو صحيحًا أكبر من صفر.");
  if (!Number.isFinite(numberValue(state.discount))) warnings.push("أدخل خصمًا صحيحًا غير سالب (صفر إذا لا يوجد خصم).");
  if (state.electricityCurrent !== "" && !Number.isFinite(numberValue(state.electricityCurrent))) warnings.push("قراءة الكهرباء غير صالحة.");
  if (rows.some(row => row.hasCurrent && !Number.isFinite(numberValue(row.current)))) warnings.push("توجد قراءة مياه غير صالحة.");

  if (
    state.electricityCurrent !== "" &&
    electricityUsage < 0
  ) {
    warnings.push(
      "قراءة الكهرباء الحالية أقل من السابقة."
    );
  }

  if (netCost < 0) {
    warnings.push(
      "قيمة الخصم أكبر من تكلفة الكهرباء."
    );
  }

  if (
    rows.some(
      row =>
        row.hasCurrent &&
        row.usage < 0
    )
  ) {
    warnings.push(
      "توجد قراءة مياه حالية أقل من القراءة السابقة."
    );
  }

  return {
    electricityUsage,
    grossCost,
    netCost,
    waterUsage,
    cupPrice,
    rows,
    warnings
  };
}

export function canClosePeriod(
  state: AppState,
  result = calculate(state)
): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(state.readingDate) || !Number.isFinite(Date.parse(state.readingDate)) || new Date(state.readingDate).toISOString().slice(0, 10) !== state.readingDate) return "أدخل تاريخًا صحيحًا بصيغة YYYY-MM-DD.";
  if (state.electricityCurrent === "") {
    return "أدخل قراءة الكهرباء الحالية.";
  }

  const missing = result.rows.filter(
    row => !row.hasCurrent
  ).length;

  if (missing) {
    return `أكمل قراءات المياه. متبقي ${missing}.`;
  }

  if (result.warnings.length) {
    return result.warnings.join(" ");
  }

  if (result.waterUsage <= 0) {
    return "مجموع استهلاك المياه يجب أن يكون أكبر من صفر.";
  }

  return null;
}

export function closePeriod(
  state: AppState,
  result = calculate(state)
): AppState {
  const error = canClosePeriod(state, result);

  if (error) {
    throw new Error(error);
  }

  const period: PeriodSummary = {
    id: `${state.readingDate}-${Date.now()}`,

    date: state.readingDate,

    electricityPrevious: state.electricityPrevious,
    electricityCurrent: numberValue(state.electricityCurrent),
    electricityUsage: result.electricityUsage,

    price: numberValue(state.electricityPrice),
    discount: numberValue(state.discount),

    grossCost: result.grossCost,
    netCost: result.netCost,

    waterUsage: result.waterUsage,
    cupPrice: result.cupPrice,

    residents: result.rows.map(row => ({
      id: row.id,
      name: row.name,
      previous: row.previous,
      current: numberValue(row.current),
      usage: row.usage,
      amount: row.amount
    }))
  };

  return {
    ...state,

    readingDate: today(),

    electricityPrevious:
      numberValue(state.electricityCurrent),

    electricityCurrent: "",

    discount: 0,

    residents: state.residents.map(row => ({
      ...row,
      previous: numberValue(row.current),
      current: ""
    })),

    history: [
      ...state.history,
      period
    ]
  };
}


export function recalculatePeriod(
  period: PeriodSummary
): PeriodSummary {
  const electricityUsage =
    period.electricityCurrent -
    period.electricityPrevious;

  const grossCost =
    electricityUsage * period.price;

  const netCost =
    grossCost - period.discount;

  const residents = period.residents.map(row => ({
    ...row,
    usage: row.current - row.previous,
    amount: 0
  }));

  const waterUsage = residents.reduce(
    (sum, row) => sum + row.usage,
    0
  );

  const cupPrice =
    waterUsage > 0
      ? netCost / waterUsage
      : 0;

  residents.forEach(row => {
    row.amount = roundMoney(
      row.usage * cupPrice
    );
  });

  const distributedTotal = roundMoney(
    residents.reduce(
      (sum, row) => sum + row.amount,
      0
    )
  );

  const difference = roundMoney(
    netCost - distributedTotal
  );

  if (difference !== 0) {
    const lastIndex = [...residents]
      .map((row, index) => ({
        row,
        index
      }))
      .reverse()
      .find(item => item.row.usage > 0)
      ?.index;

    if (lastIndex !== undefined) {
      residents[lastIndex].amount =
        roundMoney(
          residents[lastIndex].amount +
          difference
        );
    }
  }

  return {
    ...period,
    electricityUsage,
    grossCost,
    netCost,
    waterUsage,
    cupPrice,
    residents
  };
}

export function validatePeriod(
  period: PeriodSummary
): string | null {
  if (period.legacy) return "لا يمكن تعديل دورة قديمة محفوظة كملخص فقط.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(period.date) || !Number.isFinite(Date.parse(period.date)) || new Date(period.date).toISOString().slice(0, 10) !== period.date) return "أدخل تاريخًا صحيحًا بصيغة YYYY-MM-DD.";
  if (!Number.isFinite(period.electricityPrevious) || !Number.isFinite(period.electricityCurrent)) return "أدخل قراءات كهرباء صحيحة.";
  if (period.electricityCurrent < period.electricityPrevious) return "قراءة الكهرباء الحالية أقل من السابقة.";
  if (!(period.price > 0)) return "أدخل سعر كيلو صحيحًا أكبر من صفر.";
  if (!Number.isFinite(period.discount) || period.discount < 0) return "أدخل خصمًا صحيحًا غير سالب.";
  if (!period.residents.length) return "يجب أن تحتوي الدورة على مشترك واحد على الأقل.";
  if (period.residents.some(row => !row.name.trim() || !Number.isFinite(row.previous) || !Number.isFinite(row.current))) return "أدخل أسماء وقراءات مياه صحيحة.";
  if (period.residents.some(row => row.current < row.previous)) return "توجد قراءة مياه حالية أقل من القراءة السابقة.";

  const recalculated = recalculatePeriod(period);
  if (recalculated.netCost < 0) return "قيمة الخصم أكبر من تكلفة الكهرباء.";
  if (recalculated.waterUsage <= 0) return "مجموع استهلاك المياه يجب أن يكون أكبر من صفر.";
  return null;
}

export function updateSavedPeriod(
  state: AppState,
  period: PeriodSummary
): AppState {
  if (!state.history.some(item => item.id === period.id)) throw new Error("الدورة غير موجودة.");
  const error = validatePeriod(period);
  if (error) throw new Error(error);
  const updated = recalculatePeriod(period);
  return {
    ...state,
    history: state.history.map(item => item.id === period.id ? updated : item)
  };
}

export function formatNumber(
  value: number,
  digits = 2
): string {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits
  });
}

export function restoreState(raw: string): AppState {
  const data = JSON.parse(raw);
  if (!data || !Array.isArray(data.residents) || !Array.isArray(data.history) || !Number.isFinite(data.electricityPrevious)) throw new Error("Invalid saved data");
  if (data.residents.some((r: Resident) => !r || typeof r.name !== "string" || !Number.isFinite(r.id) || !Number.isFinite(r.previous) || (typeof r.current !== "number" && typeof r.current !== "string"))) throw new Error("Invalid residents");
  const history = data.history.map((p: PeriodSummary, index: number) => {
    if (!p || typeof p.date !== "string" || !Number.isFinite(p.netCost) || !Number.isFinite(p.waterUsage)) throw new Error("Invalid history");
    return { ...p, id: p.id || `legacy-${index}-${p.date}`, legacy: p.legacy || !Array.isArray(p.residents), residents: Array.isArray(p.residents) ? p.residents : [] };
  });
  return { ...createInitialState(), ...data, history };
}

export function createSaveQueue(write: (value: string) => Promise<void>) {
  let tail: Promise<void> = Promise.resolve();
  return (state: AppState) => {
    const snapshot = JSON.stringify(state);
    const next = tail.catch(() => undefined).then(() => write(snapshot));
    tail = next;
    return next;
  };
}
