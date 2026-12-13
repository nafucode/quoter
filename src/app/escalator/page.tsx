'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import Header from '@/components/Header';
import CustomerNameInput from '@/components/CustomerNameInput';
import {
  defaultEscalatorConfigRows,
  defaultEscalatorFunctionRows,
  defaultEscalatorPriceRows,
  defaultEscalatorSpecGroups,
  indoorEscalatorSchemeOne,
  indoorEscalatorSchemeOneConfigRemarks,
  escalatorSpecRows,
  EscalatorConfigRow,
  EscalatorFunctionRow,
  EscalatorPriceRow,
  EscalatorSpecGroup,
} from '@/data/escalatorDefaults';
import {
  englishOnlyEscalatorText,
  getEscalatorLabels,
  translateEscalatorSpecLabel,
  translateEscalatorValue,
} from '@/data/escalatorTranslations';
import { Lang } from '@/data/translations';
import { getCountryGroups } from '@/data/countryOptions';
import { generateEscalatorWordBlob } from '@/utils/generateEscalatorWord';

type EscalatorQuoteState = {
  country: string;
  customer: string;
  quotationNo: string;
  projectName: string;
  quotationType: string;
  quotationDate: string;
  paymentTerm: string;
  deliveryDays: number;
  validityDays: number;
  warrantyMonths: number;
  exchangeRateBasis: number;
  exchangeRateBank: 'szrcb' | 'boc';
  exchangeRateBasisSource: string;
  exchangeRateBasisMarketRate: number | null;
  exchangeRateBasisUpdatedAt: string;
  containerEstimate: string;
  freightDestination: string;
  freightCost: number;
  priceRows: EscalatorPriceRow[];
  specGroups: EscalatorSpecGroup[];
  configRows: EscalatorConfigRow[];
  functionRows: EscalatorFunctionRow[];
  language: Lang;
  englishOnly: boolean;
};

const todayQuotationNo = () => {
  const d = new Date();
  const yy = String(d.getFullYear()).slice(2);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `XFJ-ESC${yy}${mm}${dd}01`;
};

const initialState: EscalatorQuoteState = {
  country: '',
  customer: 'PA',
  quotationNo: todayQuotationNo(),
  projectName: 'Escalator Project',
  quotationType: 'FOB',
  quotationDate: new Date().toLocaleDateString('en-CA'),
  paymentTerm: 'Pay a 30% deposit within 3 days of signing to activate the contract; the 70% balance is due 7 working days before delivery.',
  deliveryDays: 35,
  validityDays: 45,
  warrantyMonths: 12,
  exchangeRateBasis: 6.65,
  exchangeRateBank: 'szrcb',
  exchangeRateBasisSource: '苏州农商行汇买价 - 0.05',
  exchangeRateBasisMarketRate: null,
  exchangeRateBasisUpdatedAt: '',
  containerEstimate: '8*40HQ',
  freightDestination: 'SHANGHAI PORT',
  freightCost: 8000,
  priceRows: defaultEscalatorPriceRows,
  specGroups: defaultEscalatorSpecGroups,
  configRows: defaultEscalatorConfigRows,
  functionRows: defaultEscalatorFunctionRows,
  language: 'en',
  englishOnly: false,
};

const STORAGE_KEY = 'xinfuji-escalator-quote';
const HISTORY_KEY = 'xinfuji-escalator-history';

const normalizeEscalatorState = (source: Partial<EscalatorQuoteState>): EscalatorQuoteState => ({
  ...initialState,
  ...source,
  specGroups: (source.specGroups || initialState.specGroups).map((group) => ({
    ...group,
    horizontalSpan:
      group.horizontalSpan === '114720 mm'
        ? '11472 mm'
        : group.horizontalSpan === '98090 mm'
          ? '9809 mm'
          : group.horizontalSpan,
    railingHeight: group.railingHeight === '1000 mm' ? '900 mm' : group.railingHeight,
  })),
});

const money = (value: number) =>
  Number(value || 0).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

const sanitizeFilePart = (value: string) => value.replace(/[/\\?%*:|"<>]/g, '-').trim();
const buildFileTitle = (state: EscalatorQuoteState) =>
  `Xinfuji-Escalator_${sanitizeFilePart(state.quotationNo || state.projectName || 'quotation')}`;
const isPriceExtraRow = (row: EscalatorPriceRow) => !row.speed && !row.inclination;
const chunkSpecGroups = (groups: EscalatorSpecGroup[], size = 3) =>
  Array.from({ length: Math.ceil(groups.length / size) }, (_, index) => groups.slice(index * size, (index + 1) * size));

export default function EscalatorQuotePage() {
  const [state, setState] = useState<EscalatorQuoteState>(initialState);
  const [saved, setSaved] = useState(false);
  const [isClient, setIsClient] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState('');
  const [quoteHistory, setQuoteHistory] = useState<any[]>([]);
  const countryGroups = useMemo(() => getCountryGroups(quoteHistory), [quoteHistory]);
  const [companies, setCompanies] = useState<{name: string; country?: string}[]>([]);
  const customers = new Map<string, string>();
  for (const c of [...quoteHistory].reverse()) {
    if (c.customer) customers.set(c.customer, c.state?.country || customers.get(c.customer) || '');
  }
  for (const c of companies) if (c?.name) customers.set(c.name, c.country || customers.get(c.name) || '');

  useEffect(() => {
    setIsClient(true);
    try {
      const list = JSON.parse(localStorage.getItem('quoter_company_options') || '[]');
      if (Array.isArray(list)) setCompanies(list.map(c => typeof c === 'string' ? {name: c} : c));
    } catch { /* Manual entry remains available. */ }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        setState(normalizeEscalatorState(JSON.parse(raw)));
      } catch {
        localStorage.removeItem(STORAGE_KEY);
      }
    }
    try {
      setQuoteHistory(JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'));
    } catch {
      setQuoteHistory([]);
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    const saveLocalDraft = () => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      setDraftSavedAt(new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
    };
    const debounce = window.setTimeout(saveLocalDraft, 900);
    const interval = window.setInterval(saveLocalDraft, 5 * 60 * 1000);
    return () => {
      window.clearTimeout(debounce);
      window.clearInterval(interval);
    };
  }, [hydrated, state]);

  useEffect(() => {
    if (!hydrated) return;
    let cancelled = false;
    const loadRate = async () => {
      try {
        const response = await fetch(`/api/exchange-rate?currency=USD&bank=${state.exchangeRateBank}`);
        if (!response.ok) return;
        const data = await response.json();
        if (cancelled) return;
        setState((prev) => ({
          ...prev,
          exchangeRateBasis: Number.isFinite(data.usdRmbBasis) ? data.usdRmbBasis : prev.exchangeRateBasis,
          exchangeRateBasisSource: data.usdRmbSource || prev.exchangeRateBasisSource,
          exchangeRateBasisMarketRate: Number.isFinite(data.usdRmbMarketRate) ? data.usdRmbMarketRate : null,
          exchangeRateBasisUpdatedAt: data.usdRmbUpdatedAt || '',
        }));
      } catch {
        // Keep the saved/manual rate when the bank source is temporarily unavailable.
      }
    };
    loadRate();
    return () => { cancelled = true; };
  }, [hydrated, state.exchangeRateBank]);

  const priceSubtotal = useMemo(
    () => state.priceRows.reduce((sum, row) => sum + Number(row.quantity || 0) * Number(row.unitPrice || 0), 0),
    [state.priceRows],
  );
  const isExw = state.quotationType === 'EXW';
  const grandTotal = priceSubtotal + (isExw ? 0 : Number(state.freightCost || 0));
  const et = getEscalatorLabels(state.language, state.englishOnly);
  const outputText = (value: string | number) => translateEscalatorValue(value, state.language, state.englishOnly);
  const specGroupPages = chunkSpecGroups(state.specGroups);

  const setField = <K extends keyof EscalatorQuoteState>(field: K, value: EscalatorQuoteState[K]) => {
    setState((prev) => ({ ...prev, [field]: value }));
  };

  const updatePriceRow = <K extends keyof EscalatorPriceRow>(id: number, field: K, value: EscalatorPriceRow[K]) => {
    setState((prev) => ({
      ...prev,
      priceRows: prev.priceRows.map((row) => (row.id === id ? { ...row, [field]: value } : row)),
    }));
  };

  const updateSpecGroup = <K extends keyof EscalatorSpecGroup>(id: number, field: K, value: EscalatorSpecGroup[K]) => {
    setState((prev) => {
      const applyIndoorScheme = field === 'installationEnvironment' && /^(indoor|室内)$/i.test(String(value).trim());
      const specGroups = prev.specGroups.map((group) => (
        group.id === id
          ? { ...group, [field]: value, ...(applyIndoorScheme ? indoorEscalatorSchemeOne : {}) }
          : group
      ));
      const allIndoor = specGroups.every((group) => /^(indoor|室内)$/i.test(group.installationEnvironment.trim()));
      return {
        ...prev,
        specGroups,
        configRows: applyIndoorScheme && allIndoor
          ? prev.configRows.map((row) => indoorEscalatorSchemeOneConfigRemarks[row.id]
            ? { ...row, remarks: indoorEscalatorSchemeOneConfigRemarks[row.id] }
            : row)
          : prev.configRows,
      };
    });
  };

  const updateConfigRow = <K extends keyof EscalatorConfigRow>(id: string, field: K, value: EscalatorConfigRow[K]) => {
    setState((prev) => ({
      ...prev,
      configRows: prev.configRows.map((row) => (row.id === id ? { ...row, [field]: value } : row)),
    }));
  };

  const updateFunctionRow = <K extends keyof EscalatorFunctionRow>(id: string, field: K, value: EscalatorFunctionRow[K]) => {
    setState((prev) => ({
      ...prev,
      functionRows: prev.functionRows.map((row) => (row.id === id ? { ...row, [field]: value } : row)),
    }));
  };

  const getNextPriceRowMeta = (rows: EscalatorPriceRow[]) => ({
    id: Math.max(0, ...rows.map((row) => row.id)) + 1,
    liftNo: String(rows.length + 1),
  });

  const addEscalatorPriceRow = () => {
    setState((prev) => {
      const lastEscalatorRow = [...prev.priceRows].reverse().find((row) => !isPriceExtraRow(row));
      return {
        ...prev,
        priceRows: [
          ...prev.priceRows,
          {
            ...getNextPriceRowMeta(prev.priceRows),
            description: 'Escalators(H=3000mm)',
            speed: lastEscalatorRow?.speed || '0.5',
            inclination: lastEscalatorRow?.inclination || '35°',
            quantity: 1,
            unitPrice: 0,
          },
        ],
      };
    });
  };

  const addExteriorCladdingRow = () => {
    setState((prev) => ({
      ...prev,
      priceRows: [
        ...prev.priceRows,
        {
          ...getNextPriceRowMeta(prev.priceRows),
          description: '430 stainless steel exterior cladding material 1.0mm ____ m²',
          speed: '',
          inclination: '',
          quantity: 1,
          unitPrice: 0,
        },
      ],
    }));
  };

  const addSpecGroup = () => {
    setState((prev) => {
      const source = prev.specGroups[prev.specGroups.length - 1] || defaultEscalatorSpecGroups[0];
      const isIndoor = /^(indoor|室内)$/i.test(source.installationEnvironment.trim());
      return {
        ...prev,
        specGroups: [
          ...prev.specGroups,
          {
            ...source,
            ...(isIndoor ? indoorEscalatorSchemeOne : {}),
            id: Math.max(0, ...prev.specGroups.map((group) => group.id)) + 1,
            no: `E${prev.specGroups.length + 1}`,
            qty: '1',
          },
        ],
      };
    });
  };

  const saveDraft = () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    const historyEntry = {
      id: `${Date.now()}`,
      quotationNo: state.quotationNo,
      projectName: state.projectName,
      customer: state.customer,
      quotationType: state.quotationType,
      quotationDate: state.quotationDate,
      escalatorCount: state.priceRows.reduce((sum, row) => sum + Number(row.quantity || 0), 0),
      grandTotal,
      savedAt: new Date().toISOString(),
      state,
    };
    const updated = [historyEntry, ...quoteHistory.filter((entry) => entry.quotationNo !== state.quotationNo)].slice(0, 200);
    setQuoteHistory(updated);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
    setDraftSavedAt(new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
    setSaved(true);
    setTimeout(() => setSaved(false), 1800);
  };

  const loadFromHistory = (entry: any) => {
    if (!window.confirm(`载入扶梯报价 ${entry.quotationNo || ''}？当前草稿将被替换。`)) return;
    const nextState = normalizeEscalatorState(entry.state);
    setState(nextState);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
  };

  const deleteFromHistory = (id: string) => {
    const updated = quoteHistory.filter((entry) => entry.id !== id);
    setQuoteHistory(updated);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
  };

  const resetDraft = () => {
    if (!window.confirm('重置扶梯报价草稿？')) return;
    localStorage.removeItem(STORAGE_KEY);
    setState(initialState);
  };

  const handleGeneratePDF = () => {
    if (window !== window.top) {
      window.open(window.location.href, '_blank');
      return;
    }
    const prevTitle = document.title;
    document.title = buildFileTitle(state);
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 500);
  };

  const handleExportWord = async () => {
    try {
      const blob = await generateEscalatorWordBlob(state);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${buildFileTitle(state)}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      alert('扶梯 Word 导出失败: ' + err.message);
    }
  };

  const inputClass = 'mt-1 w-full rounded-md border border-gray-300 p-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none';
  const sectionClass = 'rounded-lg bg-white p-4 shadow-sm';
  const previewTable = 'w-full border-collapse text-[11px] leading-tight';
  const thClass = 'border border-gray-400 bg-gray-100 p-1.5 text-center font-bold';
  const tdClass = 'border border-gray-400 p-1.5 align-middle';

  return (
    <main>
      <div className="bg-gray-100 p-4">
        <div className="sticky top-0 z-20 mb-4 rounded-lg bg-white/95 p-3 shadow-md backdrop-blur no-print">
          <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:justify-between">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:flex xl:flex-wrap">
              <Link href="/" className="py-2 px-3 bg-slate-700 text-white rounded-lg hover:bg-slate-600 text-sm font-semibold tracking-wide shadow-sm active:scale-95 transition-all text-center">
                电梯报价
              </Link>
              <Link href="/pi" className="py-2 px-3 bg-slate-900 text-white rounded-lg hover:bg-slate-700 text-sm font-semibold tracking-wide shadow-sm active:scale-95 transition-all text-center">
                PI 制作
              </Link>
              <Link href="/packing-list" className="py-2 px-3 bg-slate-700 text-white rounded-lg hover:bg-slate-600 text-sm font-semibold tracking-wide shadow-sm active:scale-95 transition-all text-center">
                箱单制作
              </Link>
              <Link href="/contract-maker/index.html?from=quote" className="py-2 px-3 bg-slate-700 text-white rounded-lg hover:bg-slate-600 text-sm font-semibold tracking-wide shadow-sm active:scale-95 transition-all text-center">
                合同制作
              </Link>
              <Link href="/escalator" className="py-2 px-3 bg-orange-600 text-white rounded-lg hover:bg-orange-700 text-sm font-semibold tracking-wide shadow-sm active:scale-95 transition-all text-center">
                扶梯报价
              </Link>
              <button onClick={resetDraft} className="py-2 px-3 bg-red-500 text-white rounded-lg hover:bg-red-600 text-sm font-semibold tracking-wide shadow-sm active:scale-95 transition-all">
                新建报价
              </button>
              <button onClick={saveDraft} className={`py-2 px-3 text-white rounded-lg text-sm font-semibold tracking-wide shadow-sm active:scale-95 transition-all ${saved ? 'bg-green-600' : 'bg-green-500 hover:bg-green-600'}`}>
                {saved ? '已保存' : '保存到报价库'}
              </button>
            </div>
            <div className="grid grid-cols-[1fr_auto_auto_auto] gap-2 xl:min-w-[580px] xl:justify-end">
              <button onClick={handleGeneratePDF} className="p-2 bg-blue-600 text-white rounded-lg shadow-md hover:bg-blue-700 font-semibold">
                {isClient && window !== window.top ? '新窗口打开并生成 PDF' : '生成 PDF'}
              </button>
              <button onClick={handleExportWord} className="px-4 p-2 bg-emerald-600 text-white rounded-lg shadow-md hover:bg-emerald-700 font-semibold tracking-wide">
                📄 Word
              </button>
              <select
                value={state.language}
                onChange={(e) => setField('language', e.target.value as Lang)}
                className="px-3 py-2 bg-gray-700 text-white rounded-lg shadow-md hover:bg-gray-800 font-semibold text-sm cursor-pointer"
                title="Switch output language"
              >
                <option value="en">🇬🇧 EN</option>
                <option value="zh">🇨🇳 中文</option>
                <option value="es">🇪🇸 ES</option>
                <option value="pt">🇧🇷 PT</option>
                <option value="fr">🇫🇷 FR</option>
                <option value="vi">🇻🇳 VI</option>
                <option value="km">🇰🇭 KM</option>
                <option value="ar">🇸🇦 AR</option>
                <option value="ru">🇷🇺 RU</option>
              </select>
              <button
                type="button"
                onClick={() => setField('englishOnly', !state.englishOnly)}
                className={`px-3 py-2 rounded-lg shadow-md font-semibold text-sm ${state.englishOnly ? 'bg-black text-white' : 'bg-white text-gray-700 border border-gray-200 hover:bg-gray-50'}`}
                title="English only output"
              >
                EN Only
              </button>
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-4 md:flex-row">
        <section className="no-print w-full space-y-4 md:w-1/2">
          <div>
            <div>
              <h1 className="text-2xl font-bold text-gray-900">扶梯报价</h1>
              <p className="text-sm text-gray-500">Escalator quotation</p>
            </div>
          </div>

          <div className={sectionClass}>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">基本信息</h2>
              <span role="status" className="text-xs font-normal text-gray-400">
                {draftSavedAt ? `草稿已保存到本机 · ${draftSavedAt}` : '本机自动保存'}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div>
                <label htmlFor="escalator-customer-name" className="text-sm font-medium text-gray-700">客户名称</label>
                <CustomerNameInput
                  id="escalator-customer-name"
                  inputClassName={inputClass}
                  value={state.customer}
                  options={[...customers].map(([name, country]) => ({ name, country }))}
                  onChange={name => setField('customer', name)}
                  onSelect={({ name, country }) => setState(s => ({ ...s, customer: name, country: country || s.country }))}
                />
              </div>
              <label className="text-sm font-medium text-gray-700">国家
                <select className={inputClass} value={state.country} onChange={e => setField('country', e.target.value)}>
                  <option value="">选择国家</option>
                  {countryGroups.map(g => <optgroup key={g.group} label={g.group}>{g.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</optgroup>)}
                </select>
              </label>
              {[
                ['quotationNo', 'Quotation No.'],
                ['projectName', 'Project Name'],
                ['quotationDate', 'Quotation Date'],
                ['paymentTerm', 'Payment Term'],
                ['containerEstimate', 'Container Estimate'],
              ].map(([field, label]) => (
                <label key={field} className="text-sm font-medium text-gray-700">
                  {label}
                  <input
                    type={field === 'quotationDate' ? 'date' : 'text'}
                    value={String(state[field as keyof EscalatorQuoteState])}
                    onChange={(e) => setField(field as keyof EscalatorQuoteState, e.target.value as never)}
                    className={inputClass}
                  />
                </label>
              ))}
              <label className="text-sm font-medium text-gray-700">
                Term
                <select
                  value={state.quotationType}
                  onChange={(e) => setField('quotationType', e.target.value)}
                  className={inputClass}
                >
                  <option>EXW</option>
                  <option>FOB</option>
                  <option>CIF</option>
                  <option>DDP</option>
                </select>
              </label>
              {!isExw && (
                <label className="text-sm font-medium text-gray-700">
                  Freight Destination
                  <input
                    type="text"
                    value={state.freightDestination}
                    onChange={(e) => setField('freightDestination', e.target.value)}
                    className={inputClass}
                  />
                </label>
              )}
              {[
                ['deliveryDays', 'Delivery Days'],
                ['validityDays', 'Validity Days'],
                ['warrantyMonths', 'Warranty Months'],
                ...(!isExw ? [['freightCost', 'Freight Cost']] : []),
              ].map(([field, label]) => (
                <label key={field} className="text-sm font-medium text-gray-700">
                  {label}
                  <input
                    type="number"
                    value={Number(state[field as keyof EscalatorQuoteState])}
                    onChange={(e) => setField(field as keyof EscalatorQuoteState, Number(e.target.value) as never)}
                    className={inputClass}
                  />
                </label>
              ))}
              <div className="md:col-span-2">
                <label className="text-sm font-medium text-gray-700">汇率基准 (USD = RMB)</label>
                <div className="mt-1 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_150px]">
                  <select
                    aria-label="汇率参考银行"
                    className={inputClass.replace('mt-1 ', '')}
                    value={state.exchangeRateBank}
                    onChange={(e) => setField('exchangeRateBank', e.target.value as 'szrcb' | 'boc')}
                  >
                    <option value="szrcb">苏州农商行汇买价 - 0.05（默认）</option>
                    <option value="boc">中国银行现汇买入价 - 0.05</option>
                  </select>
                  <input
                    aria-label="USD = RMB"
                    type="number"
                    step="0.01"
                    className={inputClass.replace('mt-1 ', '')}
                    value={state.exchangeRateBasis}
                    onChange={(e) => setField('exchangeRateBasis', Number(e.target.value))}
                  />
                </div>
                <p className="mt-1 text-xs text-gray-500">
                  <a
                    className="text-blue-600 hover:underline"
                    href={state.exchangeRateBank === 'boc' ? 'https://www.boc.cn/sourcedb/whpj/' : 'https://www.szrcb.com/szrcb/bjfw/whpj/index.shtml'}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {state.exchangeRateBasisSource}
                  </a>
                  {state.exchangeRateBasisMarketRate ? `（市场买入价 ${state.exchangeRateBasisMarketRate.toFixed(2)}` : ''}
                  {state.exchangeRateBasisMarketRate && state.exchangeRateBasisUpdatedAt ? `，更新 ${state.exchangeRateBasisUpdatedAt}）` : state.exchangeRateBasisMarketRate ? '）' : ''}
                  <span className="ml-2">可手动调整</span>
                </p>
              </div>
            </div>
          </div>

          <div className={sectionClass}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Product & Price</h2>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button onClick={addEscalatorPriceRow} className="rounded-md bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700">添加扶梯</button>
                <button onClick={addExteriorCladdingRow} className="rounded-md bg-orange-600 px-3 py-2 text-sm font-semibold text-white hover:bg-orange-700">添加外装潢</button>
              </div>
            </div>
            <div className="overflow-auto">
              <table className="min-w-[860px] w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-gray-100">
                    {['Lift NO.', 'Description', 'Speed', 'Inclination', 'Qty', 'Unit Price', ''].map((h) => (
                      <th key={h} className="border p-2 text-left">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {state.priceRows.map((row) => (
                    isPriceExtraRow(row) ? (
                      <tr key={row.id}>
                        <td className="border p-1"><input className={inputClass} value={row.liftNo} onChange={(e) => updatePriceRow(row.id, 'liftNo', e.target.value)} /></td>
                        <td className="border p-1" colSpan={3}><input className={inputClass} value={row.description} onChange={(e) => updatePriceRow(row.id, 'description', e.target.value)} /></td>
                        <td className="border p-1"><input className={inputClass} type="number" value={row.quantity} onChange={(e) => updatePriceRow(row.id, 'quantity', Number(e.target.value))} /></td>
                        <td className="border p-1"><input className={inputClass} type="number" value={row.unitPrice} onChange={(e) => updatePriceRow(row.id, 'unitPrice', Number(e.target.value))} /></td>
                        <td className="border p-1 text-center">
                          <button
                            onClick={() => setState((prev) => ({ ...prev, priceRows: prev.priceRows.filter((item) => item.id !== row.id) }))}
                            className="rounded bg-red-50 px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-100"
                          >
                            删除
                          </button>
                        </td>
                      </tr>
                    ) : (
                      <tr key={row.id}>
                        <td className="border p-1"><input className={inputClass} value={row.liftNo} onChange={(e) => updatePriceRow(row.id, 'liftNo', e.target.value)} /></td>
                        <td className="border p-1"><input className={inputClass} value={row.description} onChange={(e) => updatePriceRow(row.id, 'description', e.target.value)} /></td>
                        <td className="border p-1"><input className={inputClass} value={row.speed} onChange={(e) => updatePriceRow(row.id, 'speed', e.target.value)} /></td>
                        <td className="border p-1"><input className={inputClass} value={row.inclination} onChange={(e) => updatePriceRow(row.id, 'inclination', e.target.value)} /></td>
                        <td className="border p-1"><input className={inputClass} type="number" value={row.quantity} onChange={(e) => updatePriceRow(row.id, 'quantity', Number(e.target.value))} /></td>
                        <td className="border p-1"><input className={inputClass} type="number" value={row.unitPrice} onChange={(e) => updatePriceRow(row.id, 'unitPrice', Number(e.target.value))} /></td>
                        <td className="border p-1 text-center">
                          <button
                            onClick={() => setState((prev) => ({ ...prev, priceRows: prev.priceRows.filter((item) => item.id !== row.id) }))}
                            className="rounded bg-red-50 px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-100"
                          >
                            删除
                          </button>
                        </td>
                      </tr>
                    )
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className={sectionClass}>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold">Specification</h2>
              <button onClick={addSpecGroup} className="rounded-md bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700">添加规格列</button>
            </div>
            <div className="space-y-4">
              {state.specGroups.map((group) => (
                <div key={group.id} className="rounded-md border border-gray-200 p-3">
                  <div className="mb-3 flex items-center justify-between">
                    <input className="rounded border border-gray-300 px-2 py-1 font-semibold" value={group.no} onChange={(e) => updateSpecGroup(group.id, 'no', e.target.value)} />
                    <button
                      onClick={() => setState((prev) => ({ ...prev, specGroups: prev.specGroups.filter((item) => item.id !== group.id) }))}
                      className="rounded bg-red-50 px-2 py-1 text-xs font-semibold text-red-600 hover:bg-red-100"
                    >
                      删除列
                    </button>
                  </div>
                  <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                    {escalatorSpecRows.slice(1).map((row) => (
                      <label key={`${group.id}-${row.key}`} className="text-xs font-medium text-gray-600">
                        {row.label}
                        <input
                          className={inputClass}
                          value={String(group[row.key] ?? '')}
                          onChange={(e) => updateSpecGroup(group.id, row.key, e.target.value as never)}
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className={sectionClass}>
            <h2 className="mb-3 text-lg font-semibold">主要配置表</h2>
            <div className="max-h-[520px] overflow-auto">
              <table className="min-w-[760px] w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-gray-100">
                    {['NO.', 'Name', 'Brand', 'Remarks'].map((h) => <th key={h} className="border p-2 text-left">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {state.configRows.map((row) => (
                    <tr key={row.id} className={row.section ? 'bg-gray-50 font-semibold' : ''}>
                      <td className="border p-1"><input className={inputClass} value={row.no} onChange={(e) => updateConfigRow(row.id, 'no', e.target.value)} /></td>
                      <td className="border p-1"><input className={inputClass} value={row.name} onChange={(e) => updateConfigRow(row.id, 'name', e.target.value)} /></td>
                      <td className="border p-1"><input className={inputClass} value={row.brand} onChange={(e) => updateConfigRow(row.id, 'brand', e.target.value)} /></td>
                      <td className="border p-1"><input className={inputClass} value={row.remarks} onChange={(e) => updateConfigRow(row.id, 'remarks', e.target.value)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className={sectionClass}>
            <h2 className="mb-3 text-lg font-semibold">Main Function Description</h2>
            <div className="max-h-[480px] overflow-auto">
              <table className="min-w-[820px] w-full border-collapse text-sm">
                <thead>
                  <tr className="bg-gray-100">
                    {['No.', 'Function Name', 'Function Description'].map((h) => <th key={h} className="border p-2 text-left">{h}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {state.functionRows.map((row) => (
                    <tr key={row.id}>
                      <td className="border p-1"><input className={inputClass} value={row.no} onChange={(e) => updateFunctionRow(row.id, 'no', e.target.value)} /></td>
                      <td className="border p-1"><input className={inputClass} value={row.name} onChange={(e) => updateFunctionRow(row.id, 'name', e.target.value)} /></td>
                      <td className="border p-1"><input className={inputClass} value={row.description} onChange={(e) => updateFunctionRow(row.id, 'description', e.target.value)} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

        </section>

        <section className="print-only-full-width sticky top-4 h-screen w-full overflow-y-auto md:w-1/2">
          <div className="w-full rounded-lg bg-white p-4 text-[12px] leading-snug text-black shadow-sm print:p-0 print:shadow-none">
            <Header />
            <div className="p-4">
            <h2 className="mb-4 border-b pb-2 text-3xl font-bold">{et.quotation}</h2>
            <p className="mb-4">
              {et.intro}
            </p>
            <div className="mb-3 grid grid-cols-2 gap-2">
              <p><b>{et.customer}:</b> {state.customer}{state.country && ` · ${state.country}`}</p>
              <p><b>{et.term}:</b> {state.quotationType}</p>
              <p><b>{et.quotationNo}:</b> {state.quotationNo}</p>
              <p><b>{et.project}:</b> {state.projectName}</p>
              <p><b>{et.date}:</b> {state.quotationDate}</p>
            </div>

            <h3 className="mb-2 mt-4 text-base font-bold">{et.productPrice}</h3>
            <table className={previewTable}>
              <thead>
                <tr>
                  {[et.liftNo, et.description, et.speed, et.inclination, et.quantity, et.unitPrice, et.totalPrice].map((h) => (
                    <th key={h} className={thClass}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {state.priceRows.map((row) => (
                  isPriceExtraRow(row) ? (
                    <tr key={row.id}>
                      <td className={`${tdClass} text-center`}>{row.liftNo}</td>
                      <td className={tdClass} colSpan={3}>{outputText(row.description)}</td>
                      <td className={`${tdClass} text-center`}>{row.quantity}</td>
                      <td className={`${tdClass} text-right`}>{money(row.unitPrice)}</td>
                      <td className={`${tdClass} text-right`}>{money(Number(row.quantity || 0) * Number(row.unitPrice || 0))}</td>
                    </tr>
                  ) : (
                    <tr key={row.id}>
                      <td className={`${tdClass} text-center`}>{row.liftNo}</td>
                      <td className={tdClass}>{outputText(row.description)}</td>
                      <td className={`${tdClass} text-center`}>{row.speed}</td>
                      <td className={`${tdClass} text-center`}>{row.inclination}</td>
                      <td className={`${tdClass} text-center`}>{row.quantity}</td>
                      <td className={`${tdClass} text-right`}>{money(row.unitPrice)}</td>
                      <td className={`${tdClass} text-right`}>{money(Number(row.quantity || 0) * Number(row.unitPrice || 0))}</td>
                    </tr>
                  )
                ))}
                {!isExw && (
                  <tr>
                    <td className={`${tdClass} text-right`} colSpan={6}>{et.freight(state.freightDestination)}</td>
                    <td className={`${tdClass} text-right`}>{money(state.freightCost)}</td>
                  </tr>
                )}
                <tr className="bg-yellow-100 font-bold">
                  <td className={`${tdClass} text-right`} colSpan={6}>{et.total(state.quotationType, !isExw ? state.freightDestination : '')}</td>
                  <td className={`${tdClass} text-right`}>{money(grandTotal)}</td>
                </tr>
              </tbody>
            </table>

            <div className="mt-4 space-y-1">
              <p>{et.exchangeNote(state.exchangeRateBasis)}</p>
              <p>{et.installNote}</p>
              <p>{et.validityNote(state.validityDays)}</p>
              <p>{et.containersNote(state.containerEstimate)}</p>
              <p><b>{et.paymentTerm}</b></p>
              <p>{state.paymentTerm}</p>
              <p><b>{et.deliveryDate}</b></p>
              <p>{et.deliveryText(state.deliveryDays)}</p>
              <p><b>{et.warrantyPeriod}</b></p>
              <p>{et.warrantyText(state.warrantyMonths)}</p>
            </div>

            <div className="mt-6 overflow-x-auto print:hidden">
              <h3 className="mb-2 text-center text-lg font-bold">{et.specification}</h3>
              <table className={`${previewTable} min-w-max`}>
                <thead>
                  <tr>
                    <th className={`${thClass} min-w-36`}>{et.specificationHeader}</th>
                    {state.specGroups.map((group) => <th key={group.id} className={`${thClass} min-w-28`}>{group.no}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {escalatorSpecRows.map((row) => (
                    <tr key={row.key}>
                      <td className={`${tdClass} font-medium`}>{translateEscalatorSpecLabel(row.label, row.key, state.language, state.englishOnly)}</td>
                      {state.specGroups.map((group) => (
                        <td key={`${group.id}-${row.key}`} className={`${tdClass} text-center`}>
                          {outputText(String(group[row.key] ?? ''))}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="hidden print:block">
              {specGroupPages.map((groups, pageIndex) => (
                <section key={`spec-page-${pageIndex}`} className="escalator-spec-print-page">
                  <div className="mb-1 flex items-end justify-between border-b border-gray-400 pb-1">
                    <h3 className="text-center text-[13px] font-bold">{et.specification}</h3>
                    <span className="text-[8px] text-gray-500">
                      {state.quotationNo} · {pageIndex + 1}/{specGroupPages.length}
                    </span>
                  </div>
                  <table className="w-full table-fixed border-collapse text-[8px] leading-[1.12]">
                    <colgroup>
                      <col className="w-[25%]" />
                      <col className="w-[25%]" />
                      <col className="w-[25%]" />
                      <col className="w-[25%]" />
                    </colgroup>
                    <thead>
                      <tr>
                        <th className="border border-gray-400 bg-gray-100 p-1 text-center font-bold">{et.specificationHeader}</th>
                        {groups.map((group) => <th key={group.id} className="border border-gray-400 bg-gray-100 p-1 text-center font-bold">{group.no}</th>)}
                        {Array.from({ length: 3 - groups.length }, (_, index) => <th key={`empty-head-${index}`} className="border-0 p-0" />)}
                      </tr>
                    </thead>
                    <tbody>
                      {escalatorSpecRows.map((row) => (
                        <tr key={row.key} className="break-inside-avoid">
                          <td className="border border-gray-400 p-1 font-medium">
                            {translateEscalatorSpecLabel(row.label, row.key, state.language, state.englishOnly)}
                          </td>
                          {groups.map((group) => (
                            <td key={`${group.id}-${row.key}`} className="border border-gray-400 p-1 text-center break-words">
                              {outputText(String(group[row.key] ?? ''))}
                            </td>
                          ))}
                          {Array.from({ length: 3 - groups.length }, (_, index) => <td key={`empty-${row.key}-${index}`} className="border-0 p-0" />)}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ))}
            </div>

            <h3 className="mb-2 mt-6 text-center text-lg font-bold break-before-page">{et.configuration}</h3>
            <table className={previewTable}>
              <thead>
                <tr>
                  {[et.configNo, et.configName, et.configBrand, et.configRemarks].map((h) => <th key={h} className={thClass}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {state.configRows.map((row) => (
                  <tr key={row.id} className={row.section ? 'bg-gray-100 font-bold' : ''}>
                    <td className={`${tdClass} text-center`}>{state.englishOnly ? englishOnlyEscalatorText(row.no) : row.no}</td>
                    <td className={tdClass}>{state.englishOnly ? englishOnlyEscalatorText(row.name) : row.name}</td>
                    <td className={`${tdClass} text-center`}>{state.englishOnly ? englishOnlyEscalatorText(row.brand) : row.brand}</td>
                    <td className={tdClass}>{state.englishOnly ? englishOnlyEscalatorText(row.remarks) : row.remarks}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <h3 className="mb-2 mt-6 text-center text-lg font-bold break-before-page">{et.functionDescription}</h3>
            <table className={previewTable}>
              <thead>
                <tr>
                  {[et.functionNo, et.functionName, et.functionText].map((h) => <th key={h} className={thClass}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {state.functionRows.map((row) => (
                  <tr key={row.id}>
                    <td className={`${tdClass} text-center`}>{row.no}</td>
                    <td className={tdClass}>{state.englishOnly ? englishOnlyEscalatorText(row.name) : row.name}</td>
                    <td className={tdClass}>{state.englishOnly ? englishOnlyEscalatorText(row.description) : row.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <p className="mt-5 text-[11px]">
              {et.finalNote}
            </p>
            </div>
          </div>
        </section>
        </div>

        {isClient && (
          <div className="mt-6 no-print">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-semibold text-gray-700">
                扶梯历史报价
                <span className="ml-2 text-sm font-normal text-gray-400">{quoteHistory.length} 份</span>
              </h2>
              {quoteHistory.length > 0 && (
                <button
                  onClick={() => {
                    if (window.confirm('清空全部扶梯历史？')) {
                      setQuoteHistory([]);
                      localStorage.removeItem(HISTORY_KEY);
                    }
                  }}
                  className="text-xs text-red-400 hover:text-red-600"
                >
                  清空
                </button>
              )}
            </div>

            {quoteHistory.length === 0 ? (
              <div className="rounded-lg border border-dashed border-gray-200 bg-white p-6 text-center text-sm text-gray-400">
                还没有保存的扶梯报价。填好后点击顶部「保存草稿」即可保存到历史。
              </div>
            ) : (
              <div className="overflow-hidden rounded-lg border border-gray-200 bg-white divide-y divide-gray-100">
                {quoteHistory.map((entry) => {
                  const savedAt = new Date(entry.savedAt).toLocaleDateString('zh-CN', {
                    month: 'numeric',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  });
                  const total = entry.grandTotal ? `$${Math.round(entry.grandTotal).toLocaleString()}` : '—';
                  return (
                    <div key={entry.id} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-orange-50">
                      <span className="w-12 shrink-0 text-center text-xs font-bold text-orange-600">{entry.quotationType}</span>
                      <span className="w-24 shrink-0 text-xs text-gray-400">{entry.quotationDate}</span>
                      <div className="w-40 shrink-0">
                        <div className="truncate text-sm font-bold text-gray-800">{entry.quotationNo}</div>
                        <div className="truncate text-xs text-gray-400">{entry.projectName}</div>
                      </div>
                      <div className="min-w-0 flex-1 truncate text-xs text-gray-500">{entry.customer}</div>
                      <span className="w-20 shrink-0 text-right text-xs text-gray-500">{entry.escalatorCount || 0} 台</span>
                      <span className="w-24 shrink-0 text-right text-sm font-semibold text-gray-700">{total}</span>
                      <span className="w-20 shrink-0 text-right text-xs text-gray-400">{savedAt}</span>
                      <div className="flex shrink-0 gap-1.5">
                        <button
                          onClick={() => loadFromHistory(entry)}
                          className="rounded bg-blue-500 px-3 py-1 text-xs text-white transition-colors hover:bg-blue-600"
                        >
                          载入
                        </button>
                        <button
                          onClick={() => deleteFromHistory(entry.id)}
                          className="rounded border border-red-200 px-2 py-1 text-xs text-red-400 transition-colors hover:border-red-400 hover:text-red-600"
                        >
                          删除
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
