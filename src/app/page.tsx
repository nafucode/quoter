
"use client";
import { Fragment, useState, useMemo, useEffect, useRef } from 'react';
import { optionalItemOwner } from '@/utils/optionalItemOwner';
import { isDumbwaiter } from '@/utils/isDumbwaiter';
import DumbwaiterConfiguration from '@/components/DumbwaiterConfiguration';
import QuoteToolbar from '@/components/QuoteToolbar';
import Header from '@/components/Header';
import ElevatorForm from '@/components/ElevatorForm';
import { quoteFingerprint } from '@/utils/quoteFingerprint';
import { quoteFreightLabel } from '@/utils/quoteFreightLabel';
import { CopyPlus, Search, X } from 'lucide-react';
import { elevatorCategories, createQuoteFromTemplate } from '@/utils/quoteTemplate';
import { filterQuoteHistory } from '@/utils/filterQuoteHistory';
import EditorNavigator from '@/components/EditorNavigator';
import { useQuoteStore } from '@/store/useQuoteStore';
import { hasDraftReadError, quoteStorage } from '@/utils/localImageLibrary';
import { getTranslations } from '@/data/translations';
import { generateWordBlob } from '@/utils/generateWord';
import { translateValueToZh } from '@/data/zhValueMap';
import { translateValueToEs } from '@/data/esValueMap';
import { translateValueToFr } from '@/data/frValueMap';
import { translateValueToVi } from '@/data/viValueMap';
import { translateValueToKm } from '@/data/kmValueMap';
import { translateValueToAr } from '@/data/arValueMap';
import { standardFeatures } from '@/data/standardFeatures';
import { isPlatformLift, platformText } from '@/data/partListDefaults';
import { platformFeatures } from '@/data/platformFeatures';
import { translateStandardFeature } from '@/data/standardFeatureTranslations';
import { countryGroups } from '@/data/countryOptions';
import { countryPorts } from '@/data/countryPorts';
import CompanyShowcase, { type CompanyShowcaseHandle } from '@/components/CompanyShowcase';

const warrantyTextOptions = [
  {
    label: 'Default warranty text',
    value: 'default',
  },
  {
    label: 'Core components 5 years / Complete elevator 2 years',
    value:
      'Core components (Motor, Controller, and Door Operator): 5-year warranty. Complete elevator: 2-year warranty, effective from the date of shipment.',
  },
];

const paymentTermOptions = [
  {
    label: '30% deposit / 70% before delivery',
    value: 'Pay a 30% deposit within 3 days of signing to activate the contract; the 70% balance is due 7 working days before delivery.',
  },
  {
    label: '100% irrevocable L/C at sight',
    value: '100% payment by irrevocable Letter of Credit at sight.',
  },
  {
    label: '50% deposit / 50% irrevocable L/C at sight',
    value: '50% payment by T/T as deposit; the remaining 50% by irrevocable Letter of Credit at sight.',
  },
];

type CompanyOption = { name: string; country: string };

const normalizeCompanyOptions = (options: unknown[]): CompanyOption[] => {
  const normalized = options
    .map((option) =>
      typeof option === 'string'
        ? { name: option.trim(), country: '' }
        : {
            name: typeof (option as CompanyOption)?.name === 'string' ? (option as CompanyOption).name.trim() : '',
            country: typeof (option as CompanyOption)?.country === 'string' ? (option as CompanyOption).country : '',
          },
    )
    .filter((option) => option.name);
  const unique = new Map<string, CompanyOption>();
  normalized.forEach((option) => {
    const key = option.name.toLocaleLowerCase();
    const existing = unique.get(key);
    if (!existing) unique.set(key, option);
    else if (!existing.country && option.country) unique.set(key, { ...existing, country: option.country });
  });
  return Array.from(unique.values())
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
};

const DEFAULT_FREIGHT_PLACEHOLDER = 'e.g., Port of Shanghai';
const EXW_PICKUP_DESTINATION = 'Pickup from factory arranged by the customer. 客户安排工厂自提。';
const NIGERIA_YY_CARGO_DESTINATION = 'To YY cargo Yiwu Warehouse China';
const GHANA_SF_YIWU_DESTINATION = 'From factory to SF Yiwu warehouse China.';

const formatFreightText = (dest: string, freight: (dest: string) => string) => {
  const normalized = dest.trim().toLowerCase();
  if (normalized.startsWith('from factory')) return `${dest} :`;
  if (normalized.startsWith('to ')) return `Local fee and Freight from factory ${dest} :`;
  return freight(dest);
};

const localizedFreightDestination = (dest: string, language: string) =>
  (language === 'zh' || language === 'zh-en') && dest === 'SHANGHAI PORT' ? '上海港' : dest;

const isCargoElevator = (elevator: any) =>
  /freight|cargo/i.test(String(elevator?.description ?? '')) || /^THJW?/i.test(String(elevator?.type ?? ''));

const cargoAdjustedFeatureText = (text: string, hasCargoElevator: boolean) =>
  hasCargoElevator ? text.replace('Leveling when power failure (ARD) included', 'Leveling when power failure (ARD)') : text;

type ExportKind = 'pdf' | 'word';
type ExportPreflightIssue = { category: string; message: string };

const hasEffectValue = (value: unknown) => {
  if (typeof value === 'string') return Boolean(value.trim());
  if (!value || typeof value !== 'object' || !('value' in value)) return false;
  return Boolean(String(value.value ?? '').trim());
};

const getProposalCabinCount = (elevator: any) =>
  Math.min(3, Math.max(1, Number(elevator?.proposalCabinCount) || (elevator?.showThreeCabinsInProposal ? 3 : 1)));

const getExportPreflightIssues = (state: ReturnType<typeof useQuoteStore.getState>): ExportPreflightIssue[] => {
  const issues: ExportPreflightIssue[] = [];
  const isProposal = state.documentMode === 'proposal';
  const showCommercialContent = !isProposal || state.showProposalCommercial;
  if (!state.companyName.trim() || state.companyName.trim() === 'Your Company Name') {
    issues.push({ category: '客户信息', message: '尚未填写正式的客户公司名称。' });
  }
  if (state.country === 'Peru' && !state.ruc.trim()) {
    issues.push({ category: '客户信息', message: '秘鲁客户尚未填写 RUC 税号。' });
  }

  state.elevators.forEach((elevator, index) => {
    const label = elevator.title || `电梯 #L${index + 1}`;
    if (showCommercialContent && !(Number(elevator.unitPrice) > 0)) {
      issues.push({ category: '价格', message: `${label} 的单价为空或为 0。` });
    }
    const effect = elevator.cabinEffect || {};
    const missingMainImages = [
      ['CABIN', effect.cabinImage],
      ...(isProposal && getProposalCabinCount(elevator) >= 2 ? [['CABIN 2', effect.cabinImage2]] : []),
      ...(isProposal && getProposalCabinCount(elevator) >= 3 ? [['CABIN 3', effect.cabinImage3]] : []),
      ['COP', effect.copImage],
      ['LOP', effect.lopImage],
    ].filter(([, value]) => !hasEffectValue(value)).map(([name]) => name);
    if (missingMainImages.length) {
      issues.push({ category: '图片', message: `${label} 缺少 ${missingMainImages.join('、')} 效果图。` });
    }
    const missingDetailImages = [
      ['Ceiling', effect.ceiling],
      ['Button', effect.button],
      ['Floor', effect.floor],
      ['Landing Door', effect.landingDoor],
      ...(elevator.showNoneHandrailInQuote === false ? [] : [['Handrail', effect.handrail]]),
      ['COP Logo', effect.copLogo],
    ].filter(([, value]) => !hasEffectValue(value)).map(([name]) => name);
    if (missingDetailImages.length) {
      issues.push({ category: '图片', message: `${label} 缺少 ${missingDetailImages.join('、')} 图片或文字选项。` });
    }
  });

  if (!showCommercialContent) return issues;

  const destination = state.freightDestination.trim();
  const destinationMissing = !destination || destination === DEFAULT_FREIGHT_PLACEHOLDER;
  if (['CIF', 'CFR', 'FOB'].includes(state.quotationType) && destinationMissing) {
    issues.push({ category: '港口', message: `${state.quotationType} 报价尚未填写目的港。` });
  }
  const usesCifBreakdown = state.quotationType === 'CIF' && state.cifPriceDisplay === 'fob-breakdown';
  const freightAmount = usesCifBreakdown ? state.cifFreightInsurance : state.freightCost;
  if (['CIF', 'CFR'].includes(state.quotationType) && !(Number(freightAmount) > 0)) {
    issues.push({ category: '价格', message: `${state.quotationType} 报价的运费为空或为 0。` });
  }
  if (!state.paymentTerm.trim()) {
    issues.push({ category: '付款方式', message: '尚未填写付款方式。' });
  }
  return issues;
};

const Quote = () => {
  const {
    documentMode,
    showProposalCommercial,
    showCompanyShowcase,
    companyName,
    country,
    ruc,
    quotationNo,
    projectName,
    quotationType,
    cifPriceDisplay,
    fobShanghaiLocalCost,
    cifFreightInsurance,
    quotationDate,
    elevators,
    freightDestination,
    fobFreightLabel,
    freightCost,
    exchangeRate,
    targetCurrency,
    deliveryDays,
    paymentTerm,
    warrantyMonths,
    warrantyText,
    priceValidityDays,
    quoteRemarks,
    certificationStandard,
    showCertificationStandard,
    exchangeRateBasis,
    exchangeRateBank,
    exchangeRateBasisMarketRate,
    exchangeRateBasisSource,
    exchangeRateBasisUpdatedAt,
    shaftFrame,
    temperedGlass,
    installationFee,
    firstYearMaintenance,
    showPartList,
    showFunctionList,
    partListTemplate,
    partList,
    language,
    setField,
    addElevator,
    resetToDefaults,
    fetchExchangeRate,
    importState,
    updatePartListItem,
    setPartListTemplate,
  } = useQuoteStore();
  const isProposal = documentMode === 'proposal';
  const hasDumbwaiter = elevators.some(isDumbwaiter);
  const hasOtherLift = elevators.some(elevator => !isDumbwaiter(elevator));
  const hasPlatformLift = elevators.some(isPlatformLift);
  const hasStandardLift = elevators.some(elevator => !isDumbwaiter(elevator) && !isPlatformLift(elevator));
  const showCommercialContent = !isProposal || showProposalCommercial;

  const partListGroups = [
    ...(partListTemplate !== 'platform'
      ? [{ key: 'standard', title: 'Standard Elevator 标准电梯', isPlatform: false, rows: partList.filter((row) => !row.id.startsWith('platform-')) }]
      : []),
    ...(partListTemplate !== 'standard'
      ? [{ key: 'platform', title: 'Platform Lift 平台梯', isPlatform: true, rows: partList.filter((row) => row.id.startsWith('platform-')) }]
      : []),
  ];
  const availableDestinationPorts = countryPorts[country] || [];
  const shouldShowRuc = country === 'Peru' && ruc.trim();
  const exwDeliveryOptions = [
    { value: EXW_PICKUP_DESTINATION, label: EXW_PICKUP_DESTINATION, freightCost: 0 },
    ...(country === 'Nigeria'
      ? [{ value: NIGERIA_YY_CARGO_DESTINATION, label: NIGERIA_YY_CARGO_DESTINATION, freightCost: 500 }]
      : []),
    ...(country === 'Ghana'
      ? [{ value: GHANA_SF_YIWU_DESTINATION, label: GHANA_SF_YIWU_DESTINATION, freightCost: 0 }]
      : []),
  ];

  const t = getTranslations(language);
  const companyShowcaseRef = useRef<CompanyShowcaseHandle>(null);
  const selectedCertificationStandard = certificationStandard || 'CE Certification';
  const shouldShowCertificationStandard = showCertificationStandard ?? false;

  const [focusedSection, setFocusedSection] = useState<string>('');
  const [isClient, setIsClient] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const [libSaved, setLibSaved] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState('');
  useEffect(() => {
    const saved = () => setDraftSavedAt(new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }));
    const failed = () => setDraftSavedAt('');
    window.addEventListener('quoter-draft-saved', saved);
    window.addEventListener('quoter-storage-error', failed);
    return () => {
      window.removeEventListener('quoter-draft-saved', saved);
      window.removeEventListener('quoter-storage-error', failed);
    };
  }, []);
  const [preflightIssues, setPreflightIssues] = useState<ExportPreflightIssue[]>([]);
  const [pendingExport, setPendingExport] = useState<ExportKind | null>(null);
  const [quoteHistory, setQuoteHistory] = useState<any[]>([]);
  const [historySearch, setHistorySearch] = useState('');
  const [versionStatus, setVersionStatus] = useState<{
    currentSha: string;
    latestSha: string;
    currentDate: string;
    isChecking: boolean;
    canUpdate: boolean;
  }>({
    currentSha: '',
    latestSha: '',
    currentDate: '',
    isChecking: true,
    canUpdate: true,
  });
  const [shaftFrameCalc, setShaftFrameCalc] = useState({
    widthMm: 2000,
    depthMm: 2200,
    heightM: 12,
    frameType: 'aluminum' as 'aluminum' | 'steel',
  });
  const fileInputRef = useRef<HTMLInputElement>(null);

  const HISTORY_KEY = 'quoter_history';
  const CURRENT_CONTRACT_QUOTE_KEY = 'quoter_current_contract_quote';
  const COMPANY_OPTIONS_KEY = 'quoter_company_options';

  const [companyOptions, setCompanyOptions] = useState<CompanyOption[]>([]);

  useEffect(() => {
    const onStorageError = () => setStorageError(true);
    if (hasDraftReadError()) onStorageError();
    window.addEventListener('quoter-storage-error', onStorageError);
    const finishHydration = () => setIsClient(true);
    const unsubscribe = useQuoteStore.persist.onFinishHydration(finishHydration);
    if (useQuoteStore.persist.hasHydrated()) finishHydration();
    let active = true;
    quoteStorage.getItem(HISTORY_KEY).then(raw => {
      const saved = JSON.parse(raw || '[]');
      const historyEntries = Array.isArray(saved) ? saved : [];
      if (active) {
        setQuoteHistory(historyEntries);
        let storedCompanies: unknown[] = [];
        try {
          const parsed = JSON.parse(localStorage.getItem(COMPANY_OPTIONS_KEY) || '[]');
          if (Array.isArray(parsed)) storedCompanies = parsed;
        } catch { /* Rebuild from quote history below. */ }
        const recoveredCompanies = normalizeCompanyOptions([
          ...storedCompanies,
          ...historyEntries.map((entry: any) => ({
            name: entry.companyName || entry.state?.companyName || '',
            country: entry.country || entry.state?.country || '',
          })),
        ]).filter((option) => option.name !== '-' && option.name !== 'Your Company Name').slice(0, 100);
        setCompanyOptions(recoveredCompanies);
        localStorage.setItem(COMPANY_OPTIONS_KEY, JSON.stringify(recoveredCompanies));
      }
    }).catch(() => { if (active) window.alert('读取本机报价失败，请检查浏览器存储权限并刷新。'); });
    try {
      const savedCompanies = JSON.parse(localStorage.getItem(COMPANY_OPTIONS_KEY) || '[]');
      if (Array.isArray(savedCompanies)) {
        setCompanyOptions(normalizeCompanyOptions(savedCompanies));
      }
    } catch {}
    return () => { active = false; unsubscribe(); window.removeEventListener('quoter-storage-error', onStorageError); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const checkVersion = async () => {
      try {
        const [currentRes, latestRes] = await Promise.all([
          fetch('/api/version', { cache: 'no-store' }),
          fetch('https://api.github.com/repos/nafucode/quoter/commits/main', { cache: 'no-store' }),
        ]);
        const current = await currentRes.json();
        const latest = await latestRes.json();
        const currentSha = String(current.commitSha || '');
        const latestSha = String(latest.sha || '');
        let currentDate = '';
        if (currentSha && currentSha === latestSha) {
          currentDate = String(latest.commit?.committer?.date || latest.commit?.author?.date || '');
        } else if (currentSha) {
          const currentCommitRes = await fetch(`https://api.github.com/repos/nafucode/quoter/commits/${encodeURIComponent(currentSha)}`, { cache: 'no-store' });
          if (currentCommitRes.ok) {
            const currentCommit = await currentCommitRes.json();
            currentDate = String(currentCommit.commit?.committer?.date || currentCommit.commit?.author?.date || '');
          }
        }
        if (cancelled) return;
        setVersionStatus({
          currentSha,
          latestSha,
          currentDate,
          isChecking: false,
          canUpdate: !currentSha || !latestSha || currentSha !== latestSha,
        });
      } catch {
        if (cancelled) return;
        setVersionStatus((prev) => ({ ...prev, isChecking: false, canUpdate: true }));
      }
    };
    checkVersion();
    return () => {
      cancelled = true;
    };
  }, []);

  const historySequenceById = useMemo(() => {
    const sequence = new Map<string, string>();
    [...quoteHistory]
      .sort((a, b) => {
        const aTime = new Date(a.savedAt || 0).getTime();
        const bTime = new Date(b.savedAt || 0).getTime();
        return aTime - bTime;
      })
      .forEach((entry, index) => {
        sequence.set(String(entry.id), String(index + 1).padStart(3, '0'));
      });
    return sequence;
  }, [quoteHistory]);

  const filteredQuoteHistory = useMemo(
    () => filterQuoteHistory(quoteHistory, historySearch),
    [quoteHistory, historySearch],
  );

  const saveToHistory = async (entry: any, preserveId?: number) => {
    const saved = JSON.parse(await quoteStorage.getItem(HISTORY_KEY) || '[]');
    const fingerprint = quoteFingerprint(entry.state);
    if (saved.some((old: typeof entry) => old.quotationNo === entry.quotationNo && quoteFingerprint(old.state) === fingerprint)) return false;
    const updated = [entry, ...saved].slice(0, 300);
    const preserved = saved.find((item: any) => item.id === preserveId);
    if (preserved && !updated.some((item: any) => item.id === preserveId)) updated[updated.length - 1] = preserved;
    await quoteStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
    setQuoteHistory(updated);
    return true;
  };

  const deleteFromHistory = async (id: number) => {
    try {
      const updated = quoteHistory.filter(e => e.id !== id);
      await quoteStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
      setQuoteHistory(updated);
    } catch { window.alert('删除失败，原报价仍然保留。'); }
  };

  const saveCompanyOption = () => {
    const trimmedName = companyName.trim();
    if (!trimmedName) return;
    setCompanyOptions(prev => {
      const updated = normalizeCompanyOptions([
        { name: trimmedName, country },
        ...prev.filter(option => option.name.toLocaleLowerCase() !== trimmedName.toLocaleLowerCase()),
      ]).slice(0, 100);
      localStorage.setItem(COMPANY_OPTIONS_KEY, JSON.stringify(updated));
      return updated;
    });
  };

  const selectCompanyOption = (name: string) => {
    const selected = companyOptions.find(option => option.name === name);
    if (!selected) return;
    setField('companyName', selected.name);
    if (selected.country) setField('country', selected.country);
  };

  const handleQuotationTypeChange = (value: string) => {
    setField('quotationType', value);
    const shouldUseDefaultDestination =
      !freightDestination ||
      freightDestination === DEFAULT_FREIGHT_PLACEHOLDER ||
      freightDestination === 'SHANGHAI PORT' ||
      countryPorts[country]?.includes(freightDestination) ||
      quotationType === 'EXW';
    if (value === 'FOB' && shouldUseDefaultDestination) {
      setField('freightDestination', 'SHANGHAI PORT');
    }
    if ((value === 'CIF' || value === 'CFR') && shouldUseDefaultDestination && availableDestinationPorts[0]) {
      setField('freightDestination', availableDestinationPorts[0]);
    }
    if (value === 'EXW' && shouldUseDefaultDestination) {
      setField('freightDestination', EXW_PICKUP_DESTINATION);
      setField('freightCost', 0);
    }
  };

  const handleCifPriceDisplayChange = (value: 'total' | 'fob-breakdown') => {
    setField('cifPriceDisplay', value);
    if (value === 'fob-breakdown' && !(Number(cifFreightInsurance) > 0)) {
      setField('cifFreightInsurance', Number(freightCost) || 0);
    }
  };

  const handleCountryChange = (value: string) => {
    setField('country', value);
    const ports = countryPorts[value] || [];
    const shouldUseDefaultDestination =
      (quotationType === 'CIF' || quotationType === 'CFR') &&
      ports[0] &&
      (!freightDestination ||
        freightDestination === DEFAULT_FREIGHT_PLACEHOLDER ||
        freightDestination === 'SHANGHAI PORT' ||
        countryPorts[country]?.includes(freightDestination));
    if (shouldUseDefaultDestination) {
      setField('freightDestination', ports[0]);
    }
    if (quotationType === 'EXW' && value !== 'Nigeria' && freightDestination === NIGERIA_YY_CARGO_DESTINATION) {
      setField('freightDestination', EXW_PICKUP_DESTINATION);
      setField('freightCost', 0);
    }
    if (quotationType === 'EXW' && value !== 'Ghana' && freightDestination === GHANA_SF_YIWU_DESTINATION) {
      setField('freightDestination', EXW_PICKUP_DESTINATION);
      setField('freightCost', 0);
    }
  };

  const handleExwDeliveryOptionChange = (value: string) => {
    const option = exwDeliveryOptions.find((item) => item.value === value);
    if (!option) return;
    setField('freightDestination', option.value);
    setField('freightCost', option.freightCost);
  };

  const loadFromHistory = (entry: any) => {
    if (!window.confirm(`载入报价 ${entry.quotationNo}？当前草稿将被替换。`)) return;
    importState(entry.state);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const useAsTemplate = async (entry: any) => {
    if (!window.confirm('用这份报价新建？将保留参数、图片和价格，清空公司、项目名称及客户税号。当前草稿会先保存到报价库，原报价不会改变。')) return;
    try {
      const saved = JSON.parse(await quoteStorage.getItem(HISTORY_KEY) || '[]');
      const next = createQuoteFromTemplate(entry.state, [quotationNo, ...saved.map((item: any) => item.quotationNo || '')]);
      const current: any = buildCurrentQuoteEntry();
      current.id = Date.now();
      delete current.source;
      await saveToHistory(current, entry.id);
      importState(next);
      setLibSaved(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error: any) {
      window.alert(`未能创建模板报价：${error.message}。当前草稿未替换。`);
    }
  };

  const buildCurrentQuoteEntry = () => {
    const s = useQuoteStore.getState();
    const libraryImage = (value: unknown) =>
      typeof value === 'string' && (value.startsWith('/') || /^data:image\/(?:png|jpeg|webp);base64,/.test(value)) ? value : '';
    const safeHybrid = (field: any) => {
      if (field?.type === 'text') return { type: 'text', value: field.value || '' };
      if (field?.type === 'image') return { type: 'image', value: libraryImage(field.value) };
      return { type: field?.type || 'text', value: '' };
    };
    const safeElevators = s.elevators.map((e: any) => ({
      ...e,
      cabinEffect: {
        cabinImage: libraryImage(e.cabinEffect?.cabinImage),
        cabinImage2: libraryImage(e.cabinEffect?.cabinImage2),
        cabinImage3: libraryImage(e.cabinEffect?.cabinImage3),
        copImage: libraryImage(e.cabinEffect?.copImage),
        lopImage: libraryImage(e.cabinEffect?.lopImage),
        ceiling: safeHybrid(e.cabinEffect?.ceiling),
        button: safeHybrid(e.cabinEffect?.button),
        floor: safeHybrid(e.cabinEffect?.floor),
        landingDoor: safeHybrid(e.cabinEffect?.landingDoor),
        handrail: safeHybrid(e.cabinEffect?.handrail),
        copLogo: safeHybrid(e.cabinEffect?.copLogo),
      },
    }));
    const safeState = {
      documentMode: s.documentMode,
      showProposalCommercial: s.showProposalCommercial,
      showCompanyShowcase: s.showCompanyShowcase,
      companyName: s.companyName, country: s.country, ruc: s.ruc, quotationNo: s.quotationNo, projectName: s.projectName,
      quotationType: s.quotationType, quotationDate: s.quotationDate,
      elevators: safeElevators, freightDestination: s.freightDestination,
      ...(s.fobFreightLabel.trim() ? { fobFreightLabel: s.fobFreightLabel.trim() } : {}),
      freightCost: s.freightCost, exchangeRate: s.exchangeRate, targetCurrency: s.targetCurrency,
      cifPriceDisplay: s.cifPriceDisplay,
      fobShanghaiLocalCost: s.fobShanghaiLocalCost,
      cifFreightInsurance: s.cifFreightInsurance,
      exchangeRateBasis: s.exchangeRateBasis, language: s.language,
      nextId: s.nextId, deliveryDays: s.deliveryDays, paymentTerm: s.paymentTerm,
      warrantyMonths: s.warrantyMonths, warrantyText: s.warrantyText, priceValidityDays: s.priceValidityDays,
      quoteRemarks: s.quoteRemarks,
      grandTotal,
      certificationStandard: s.certificationStandard || 'CE Certification',
      showCertificationStandard: s.showCertificationStandard ?? false,
      shaftFrame: s.shaftFrame,
      temperedGlass: s.temperedGlass,
      installationFee: s.installationFee,
      firstYearMaintenance: s.firstYearMaintenance,
      showPartList: s.showPartList, showFunctionList: s.showFunctionList,
      partListTemplate: s.partListTemplate,
      partList: s.partList,
    };
    return {
      id: `current-${Date.now()}`,
      quotationNo: s.quotationNo || 'Current quotation',
      projectName: s.projectName,
      companyName: s.companyName,
      country: s.country,
      ruc: s.ruc,
      quotationType: s.quotationType,
      quotationDate: s.quotationDate,
      grandTotal,
      targetCurrency: s.targetCurrency,
      elevatorCount: s.elevators.length,
      elevatorTypes: s.elevators.map((e: any) => e.type).filter(Boolean),
      elevatorCategories: elevatorCategories({ state: s }),
      savedAt: new Date().toISOString(),
      state: safeState,
      source: 'current-quote',
    };
  };

  const persistCurrentQuoteForContract = () => {
    try {
      localStorage.setItem(CURRENT_CONTRACT_QUOTE_KEY, JSON.stringify(buildCurrentQuoteEntry()));
    } catch (err) {
      console.warn('Failed to prepare contract quote', err);
    }
  };

  // Receive a quote from the SEO workbench library and restore it
  useEffect(() => {
    const handler = (e: MessageEvent) => {
      if (e.data?.type === 'LOAD_QUOTE') {
        if (window.confirm(`载入报价 ${e.data.state?.quotationNo || ''}？当前草稿将被替换。`)) {
          importState(e.data.state);
        }
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [importState]);

  const handleSaveToLibrary = async (beforeNew = false) => {
    try {
      const s = useQuoteStore.getState();
      const historyEntry: any = buildCurrentQuoteEntry();
      historyEntry.id = Date.now();
      delete historyEntry.source;
      const quote = {
        quotationNo: s.quotationNo, projectName: s.projectName,
        companyName: s.companyName, country: s.country, ruc: s.ruc, quotationType: s.quotationType,
        quotationDate: s.quotationDate, grandTotal,
        targetCurrency: s.targetCurrency, elevatorCount: s.elevators.length,
        elevatorCategories: historyEntry.elevatorCategories,
        savedAt: new Date().toISOString(),
        state: historyEntry.state,
      };

      const inserted = await saveToHistory(historyEntry);
      if (beforeNew) resetToDefaults();
      // 如果在 iframe 里（SEO 工作台），通知父窗口保存到报价库
      if (inserted && window.parent !== window) {
        window.parent.postMessage({ type: 'SAVE_QUOTE', quote }, '*');
      }

      setLibSaved(true);
      setTimeout(() => setLibSaved(false), 2000);
    } catch (err: any) {
      alert('保存失败: ' + err.message);
    }
  };

  const buildQuotationFileTitle = (company: string, project: string, mode: 'quotation' | 'proposal' = documentMode) => {
    const sanitize = (s: string) => s.replace(/[/\\?%*:|"<>]/g, '-').trim();
    return `${mode === 'proposal' ? 'Technical-Proposal' : 'Quotation'}-${sanitize(company)}-${sanitize(project)}`;
  };

  const performGeneratePDF = async () => {
    // When embedded as iframe in SEO workbench, window.print() is unreliable.
    // Open in a new tab so the user can print from a clean context.
    if (window !== window.top) {
      window.open(window.location.href, '_blank');
      return;
    }
    if (showCompanyShowcase) {
      try {
        if (!companyShowcaseRef.current) throw new Error('Showcase unavailable');
        await companyShowcaseRef.current.prepare();
      } catch {
        alert('企业展示图片生成失败，请刷新重试，避免导出不完整的 PDF。');
        return;
      }
    }
    // Set document.title so the browser uses it as the default PDF filename.
    const pdfTitle = buildQuotationFileTitle(companyName, projectName, documentMode);
    const prevTitle = document.title;
    document.title = pdfTitle;
    window.print();
    // Restore after a tick (print dialog is synchronous on most browsers)
    setTimeout(() => { document.title = prevTitle; }, 500);
  };

  const performExportWord = async () => {
    try {
      const s = useQuoteStore.getState();
      const blob = await generateWordBlob({
        documentMode: s.documentMode,
        showProposalCommercial: s.showProposalCommercial,
        showCompanyShowcase: s.showCompanyShowcase,
        companyName: s.companyName,
        country: s.country,
        ruc: s.ruc,
        quotationNo: s.quotationNo,
        projectName: s.projectName,
        quotationType: s.quotationType,
        quotationDate: s.quotationDate,
        elevators: s.elevators,
        freightDestination: s.freightDestination,
        fobFreightLabel: s.fobFreightLabel,
        freightCost: s.freightCost,
        cifPriceDisplay: s.cifPriceDisplay,
        fobShanghaiLocalCost: s.fobShanghaiLocalCost,
        cifFreightInsurance: s.cifFreightInsurance,
        exchangeRate: s.exchangeRate,
        targetCurrency: s.targetCurrency,
        deliveryDays: s.deliveryDays,
        paymentTerm: s.paymentTerm,
        warrantyMonths: s.warrantyMonths,
        warrantyText: s.warrantyText,
        priceValidityDays: s.priceValidityDays,
        quoteRemarks: s.quoteRemarks,
        certificationStandard: s.certificationStandard || 'CE Certification',
        showCertificationStandard: s.showCertificationStandard ?? false,
        shaftFrame: s.shaftFrame,
        temperedGlass: s.temperedGlass,
        installationFee: s.installationFee,
        firstYearMaintenance: s.firstYearMaintenance,
        showPartList: s.showPartList,
        showFunctionList: s.showFunctionList,
        partListTemplate: s.partListTemplate,
        partList: s.partList,
        language: s.language,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${buildQuotationFileTitle(s.companyName, s.projectName, s.documentMode)}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err: any) {
      alert('Word 导出失败: ' + err.message);
    }
  };

  const runExport = (kind: ExportKind) => {
    if (kind === 'pdf') performGeneratePDF();
    else void performExportWord();
  };

  const requestExport = (kind: ExportKind) => {
    const issues = getExportPreflightIssues(useQuoteStore.getState());
    if (!issues.length) {
      runExport(kind);
      return;
    }
    setPreflightIssues(issues);
    setPendingExport(kind);
  };

  const closePreflight = () => {
    setPendingExport(null);
    setPreflightIssues([]);
  };

  const continueExport = () => {
    const kind = pendingExport;
    closePreflight();
    if (kind) window.setTimeout(() => runExport(kind), 0);
  };

  const handleExport = () => {
    const state = useQuoteStore.getState();
    const jsonString = JSON.stringify(state, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quote-draft-${new Date().toISOString().split('T')[0]}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (window.confirm('确认导入此文件？当前草稿将被覆盖。')) {
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const text = e.target?.result;
          if (typeof text === 'string') {
            const newState = JSON.parse(text);
            importState(newState);
            alert('草稿导入成功！');
          }
        } catch (error) {
          console.error("Failed to parse JSON file:", error);
          alert('导入失败，文件可能已损坏或格式不正确。');
        }
      };
      reader.readAsText(file);
    }
    // Reset file input to allow importing the same file again
    event.target.value = '';
  };

  const translateValue = (v: string) => {
    if (language === 'zh-en') {
      const zhValue = translateValueToZh(v);
      return zhValue === v ? v : `${v} / ${zhValue}`;
    }
    if (language === 'zh') return translateValueToZh(v);
    if (language === 'es') return translateValueToEs(v);
    if (language === 'fr') return translateValueToFr(v);
    if (language === 'vi') return translateValueToVi(v);
    if (language === 'km') return translateValueToKm(v);
    if (language === 'ar') return translateValueToAr(v);
    return v;
  };

  const renderSpec = (label: string, value: any) => {
    const displayValue = translateValue(String(value));
    return (
      <div key={label} className="flex justify-between py-1 px-2 border-b last:border-b-0 hover:bg-gray-50">
        <span className="text-sm text-gray-600">{label}</span>
        <span className="text-sm font-medium text-right">{displayValue}</span>
      </div>
    );
  };
  const isNoneText = (value: unknown) => String(value ?? '').trim().toLowerCase() === 'none';
  const shouldShowHandrailInQuote = (elevator: any) =>
    !isNoneText(elevator?.carHandrail) || elevator?.showNoneHandrailInQuote !== false;

  useEffect(() => {
    if (focusedSection) {
      const element = document.getElementById(`preview-${focusedSection}`);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  }, [focusedSection]);

  useEffect(() => {
    if (isClient) fetchExchangeRate();
  }, [isClient, targetCurrency, exchangeRateBank, fetchExchangeRate]);

  const isExw = quotationType === 'EXW';
  const isDefaultExwNoChargeDestination =
    !freightDestination ||
    freightDestination === EXW_PICKUP_DESTINATION ||
    freightDestination === DEFAULT_FREIGHT_PLACEHOLDER ||
    freightDestination === 'SHANGHAI PORT';
  const shouldChargeFreight = !isExw || !isDefaultExwNoChargeDestination;
  const usesCifBreakdown = quotationType === 'CIF' && cifPriceDisplay === 'fob-breakdown';

  const goodsAndServicesTotal = useMemo(() => {
    const elevatorsTotal = elevators.reduce((total, elevator) => {
      const price = Number(elevator.unitPrice) || 0;
      const quantity = Number(elevator.qty) || 0;
      return total + (price * quantity);
    }, 0);
    const shaftFrameTotal = shaftFrame.enabled ? (Number(shaftFrame.price) || 0) * (Number(shaftFrame.qty) || 0) : 0;
    const temperedGlassTotal = temperedGlass.enabled ? (Number(temperedGlass.price) || 0) * (Number(temperedGlass.qty) || 0) : 0;
    const serviceTotal = [installationFee, firstYearMaintenance].reduce((sum, item) => sum + (item.enabled ? (Number(item.price) || 0) * (Number(item.qty) || 0) : 0), 0);
    return elevatorsTotal + shaftFrameTotal + temperedGlassTotal + serviceTotal;
  }, [elevators, shaftFrame, temperedGlass, installationFee, firstYearMaintenance]);
  const fobShanghaiTotal = goodsAndServicesTotal + Number(fobShanghaiLocalCost || 0);
  const grandTotal = usesCifBreakdown
    ? fobShanghaiTotal + Number(cifFreightInsurance || 0)
    : goodsAndServicesTotal + (shouldChargeFreight ? Number(freightCost) : 0);
  const fobShanghaiLabel = language === 'zh'
    ? 'FOB 上海港'
    : language === 'zh-en' ? 'FOB SHANGHAI PORT / FOB 上海港' : 'FOB SHANGHAI PORT';
  const oceanFreightInsuranceLabel = language === 'zh'
    ? `海运费和保险费至 ${localizedFreightDestination(freightDestination, language)}`
    : language === 'zh-en'
      ? `Ocean Freight & Insurance to ${freightDestination} / 海运费和保险费`
      : `Ocean Freight & Insurance to ${freightDestination}`;
  const cifTotalLabel = language === 'zh'
    ? `CIF ${localizedFreightDestination(freightDestination, language)} 总价`
    : language === 'zh-en'
      ? `TOTAL CIF ${freightDestination} / CIF 总价`
      : `TOTAL CIF ${freightDestination}`;

  const convertedTotal = useMemo(() => {
    return grandTotal * Number(exchangeRate);
  }, [grandTotal, exchangeRate]);

  const targetRoundingUnit = targetCurrency === 'NGN' ? 1000 : 1;
  const roundedConvertedTotal = useMemo(() => {
    if (!convertedTotal || !Number.isFinite(convertedTotal)) return 0;
    return Math.ceil(convertedTotal / targetRoundingUnit) * targetRoundingUnit;
  }, [convertedTotal, targetRoundingUnit]);

  const formatTargetCurrency = (amount: number) =>
    amount.toLocaleString('en-US', {
      style: 'currency',
      currency: targetCurrency,
      minimumFractionDigits: targetCurrency === 'NGN' ? 0 : 2,
      maximumFractionDigits: targetCurrency === 'NGN' ? 0 : 2,
    });

  const roundTargetCurrencyTotal = () => {
    if (!grandTotal || targetCurrency === '-' || targetCurrency === 'USD') return;
    const nextConvertedTotal = roundedConvertedTotal || convertedTotal;
    const nextRate = nextConvertedTotal / grandTotal;
    setField('exchangeRate', Number(nextRate.toFixed(8)));
  };

  const shaftFrameEstimate = useMemo(() => {
    const widthM = (Number(shaftFrameCalc.widthMm) || 0) / 1000;
    const depthM = (Number(shaftFrameCalc.depthMm) || 0) / 1000;
    const heightM = Number(shaftFrameCalc.heightM) || 0;
    const chargeHeight = heightM + 1;
    const glassArea = (widthM * 1.5 + depthM * 2) * chargeHeight;
    const glassCostRmb = glassArea * 250;
    const frameRateRmb = shaftFrameCalc.frameType === 'steel' ? 1300 : 1800;
    const frameCostRmb = frameRateRmb * chargeHeight;
    const totalRmb = glassCostRmb + frameCostRmb;
    const usdRate = Number(exchangeRateBasis) || 6.65;
    const glassCostUsd = Math.round(glassCostRmb / usdRate);
    const frameCostUsd = Math.round(frameCostRmb / usdRate);
    const totalUsd = Math.round(totalRmb / usdRate);
    const frameLabel = shaftFrameCalc.frameType === 'steel' ? 'Steel shaft frame' : 'Aluminum shaft frame';

    return {
      chargeHeight,
      glassArea,
      glassCostRmb,
      glassCostUsd,
      frameRateRmb,
      frameCostRmb,
      frameCostUsd,
      totalRmb,
      totalUsd,
      description: `${frameLabel} as Height ${heightM || 0} m`,
    };
  }, [exchangeRateBasis, shaftFrameCalc]);

  const validityUntilDate = useMemo(() => {
    if (!quotationDate || !priceValidityDays || Number(priceValidityDays) <= 0) {
      return '';
    }
    try {
      const startDate = new Date(quotationDate);
      // Check if startDate is a valid date
      if (isNaN(startDate.getTime())) {
        return '';
      }
      startDate.setDate(startDate.getDate() + Number(priceValidityDays));
      return startDate.toLocaleDateString('en-CA'); // Format as YYYY-MM-DD
    } catch (e) {
      return ''; // Return empty string if date is invalid
    }
  }, [quotationDate, priceValidityDays]);
  const zhEnDeliveryText = `${deliveryDays} days after receive down payment and confirmed drawing. / ${deliveryDays} 个工作日（收到定金及确认图纸后起算）。`;
  const zhEnPriceValidityText = `${priceValidityDays} days / ${priceValidityDays} 天${validityUntilDate ? ` (until / 至 ${validityUntilDate})` : ''}`;
  const currentVersionLabel = (() => {
    if (!versionStatus.currentDate) return '版本未知';
    const date = new Date(versionStatus.currentDate);
    if (Number.isNaN(date.getTime())) return '版本未知';
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'Asia/Shanghai',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(date);
    const month = parts.find((part) => part.type === 'month')?.value || '';
    const day = parts.find((part) => part.type === 'day')?.value || '';
    return month && day ? `${month}${day}` : '版本未知';
  })();
  const updateButtonText = versionStatus.isChecking
    ? `检查更新 · ${currentVersionLabel}`
    : versionStatus.canUpdate
      ? `更新 · ${currentVersionLabel}`
      : `已最新 · ${currentVersionLabel}`;
  const hasCargoElevator = elevators.some(isCargoElevator);

  if (!isClient) {
    return <div className="p-6">{storageError ? '无法读取本机报价，请检查浏览器存储权限。为保护原数据，暂不打开编辑器。' : '正在读取本机报价…'}<button className="ml-4 underline" onClick={() => window.location.reload()}>重新加载</button></div>;
  }

  return (
    <div className="min-h-screen bg-gray-100">
      {storageError && <div role="alert" className="p-3 bg-red-50 text-red-800 no-print">本机自动保存失败。请立即导出草稿备份，检查浏览器存储空间后再刷新。</div>}
      <div className="p-4">
        <QuoteToolbar
          quotationNo={quotationNo} language={language} saved={libSaved}
          updateLabel={updateButtonText} checkingUpdate={versionStatus.isChecking} canUpdate={versionStatus.canUpdate}
          onLanguage={value => setField('language', value)}
          onNew={() => { void handleSaveToLibrary(true); }}
          onSave={() => handleSaveToLibrary()} onExport={requestExport}
          onImport={handleImportClick} onBackup={handleExport} onContract={persistCurrentQuoteForContract}
        />
        <input type="file" ref={fileInputRef} onChange={handleFileChange} className="hidden" accept=".json" />
        <div className="flex flex-col md:flex-row md:space-x-4">
          {/* Left Side - Inputs */}
          <div className="w-full md:w-1/2 p-4 bg-white rounded-lg shadow-md no-print">
            <EditorNavigator />
            <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-gray-200 pb-3">
              <span className="text-xs font-semibold text-gray-600">文档用途</span>
              <div className="inline-grid grid-cols-2 overflow-hidden rounded-md border border-gray-300 bg-gray-50 p-0.5">
                <button
                  type="button"
                  onClick={() => setField('documentMode', 'quotation')}
                  className={`min-h-8 rounded px-3 py-1 text-xs font-semibold whitespace-nowrap ${!isProposal ? 'bg-slate-700 text-white shadow-sm' : 'text-gray-600 hover:bg-white'}`}
                >
                  Quotation 正式报价
                </button>
                <button
                  type="button"
                  onClick={() => setField('documentMode', 'proposal')}
                  className={`min-h-8 rounded px-3 py-1 text-xs font-semibold whitespace-nowrap ${isProposal ? 'bg-slate-700 text-white shadow-sm' : 'text-gray-600 hover:bg-white'}`}
                >
                  Technical Proposal 参数方案
                </button>
              </div>
              <div className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap">
                {isProposal && (
                  <label className="inline-flex min-h-7 items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2 py-1 text-[11px] font-medium text-gray-700">
                    <input
                      type="checkbox"
                      checked={showProposalCommercial}
                      onChange={(e) => setField('showProposalCommercial', e.target.checked)}
                      className="h-3.5 w-3.5 accent-slate-700"
                    />
                    显示价格与商务条款
                  </label>
                )}
                <label className="inline-flex min-h-7 items-center gap-1.5 rounded-md border border-gray-300 bg-white px-2 py-1 text-[11px] font-medium text-gray-700">
                  <input
                    type="checkbox"
                    checked={showCompanyShowcase}
                    onChange={(e) => setField('showCompanyShowcase', e.target.checked)}
                    className="h-3.5 w-3.5 accent-slate-700"
                  />
                  显示企业展示
                </label>
              </div>
            </div>
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <h2 className="flex flex-wrap items-center justify-between gap-2 text-xl font-semibold">{isProposal ? '参数方案详情' : '报价详情'}<span role="status" className="text-xs font-normal text-gray-400 no-print">{draftSavedAt ? `草稿已保存到本机 · ${draftSavedAt}` : '本机自动保存'}</span></h2>
              <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row sm:items-end">
                <div className="w-full sm:w-64">
                  <label className="block text-sm font-medium text-gray-700" title="Country">国家</label>
                  <select
                    className="mt-1 block w-full rounded-md border border-gray-300 bg-white p-2 text-sm text-gray-700 shadow-sm"
                    value={country}
                    onChange={(e) => handleCountryChange(e.target.value)}
                  >
                    <option value="">选择国家</option>
                    {countryGroups.map((group) => (
                      <optgroup key={group.group} label={group.group}>
                        {group.options.map((option) => (
                          <option key={`${group.group}-${option.value}`} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
                {country === 'Peru' && (
                  <div className="w-full sm:w-48">
                    <label className="block text-sm font-medium text-gray-700" title="RUC">秘鲁税号</label>
                    <input
                      className="mt-1 block w-full rounded-md border border-gray-300 p-2 text-sm shadow-sm"
                      value={ruc}
                      onChange={(e) => setField('ruc', e.target.value)}
                      placeholder="RUC"
                    />
                  </div>
                )}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="block text-sm font-medium text-gray-700" title="Company Name">公司名称</label>
                <div className="mt-1 flex gap-2">
                  <input
                    className="block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                    value={companyName}
                    onChange={(e) => setField('companyName', e.target.value)}
                  />
                  <button
                    type="button"
                    onClick={saveCompanyOption}
                    className="shrink-0 rounded-md bg-slate-700 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-600"
                  >
                    保存
                  </button>
                </div>
                {companyOptions.length > 0 && (
                  <select
                    className="mt-2 block w-full rounded-md border border-gray-300 bg-white p-2 text-sm text-gray-700 shadow-sm"
                    value=""
                    onChange={(e) => e.target.value && selectCompanyOption(e.target.value)}
                  >
                    <option value="">选择已保存公司</option>
                    {companyOptions.map(option => (
                      <option key={option.name} value={option.name}>
                        {option.name}{option.country ? ` · ${option.country}` : ''}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700">{isProposal ? 'Proposal No' : 'Quotation No'}<span className="block text-xs text-gray-500">{isProposal ? '方案编号' : '报价单号'}</span></label>
                <div className="mt-1 flex gap-1">
                  <input
                    className="block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                    value={quotationNo}
                    onChange={(e) => setField('quotationNo', e.target.value)}
                  />
                  <button
                    type="button"
                    title="生成单号"
                    onClick={() => {
                      const d = new Date();
                      const yy = String(d.getFullYear()).slice(2);
                      const mm = String(d.getMonth() + 1).padStart(2, '0');
                      const dd = String(d.getDate()).padStart(2, '0');
                      const prefix = `XFJ${yy}${mm}${dd}`;
                      // Find the highest seq used today in history
                      const saved = quoteHistory;
                      const used = saved
                        .map((e: any) => e.quotationNo || '')
                        .filter((n: string) => n.startsWith(prefix))
                        .map((n: string) => parseInt(n.slice(prefix.length), 10) || 0);
                      const next = used.length ? Math.max(...used) + 1 : 1;
                      setField('quotationNo', `${prefix}${String(next).padStart(2, '0')}`);
                    }}
                    className="shrink-0 px-2 py-1 text-xs bg-gray-100 hover:bg-gray-200 border border-gray-300 rounded-md text-gray-600 whitespace-nowrap"
                  >
                    ↻ 生成
                  </button>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700" title="Project Name">项目名称</label>
                <input
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                  value={projectName}
                  onChange={(e) => setField('projectName', e.target.value)}
                />
              </div>
              {showCommercialContent && <div>
                <label className="block text-sm font-medium text-gray-700" title="Quotation Type">报价类型</label>
                <select
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                  value={quotationType}
                  onChange={(e) => handleQuotationTypeChange(e.target.value)}
                >
                  <option>EXW</option>
                  <option>FOB</option>
                  <option>CIF</option>
                  <option>CFR</option>
                  <option>DDP</option>
                </select>
              </div>}
              <div>
                <label className="block text-sm font-medium text-gray-700">{isProposal ? 'Proposal Date' : 'Quotation Date'}<span className="block text-xs text-gray-500">{isProposal ? '方案日期' : '报价日期'}</span></label>
                <input
                  type="date"
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                  value={quotationDate}
                  onChange={(e) => setField('quotationDate', e.target.value)}
                />
              </div>
            </div>
            
            {showCommercialContent && <>
            <h3 className="text-lg font-semibold mt-6 mb-4 border-t pt-4" title="Freight & Currency">运费和货币</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {isExw ? (
                <>
                  <div className="sm:col-span-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm font-medium text-amber-800">
                    {EXW_PICKUP_DESTINATION}
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-medium text-gray-700" title="EXW Delivery Option">EXW 交货选项</label>
                    <select
                      className="mt-1 block w-full rounded-md border border-gray-300 bg-white p-2 text-sm text-gray-700 shadow-sm"
                      value={exwDeliveryOptions.some((option) => option.value === freightDestination) ? freightDestination : ''}
                      onChange={(e) => e.target.value && handleExwDeliveryOptionChange(e.target.value)}
                    >
                      <option value="">自定义 / Custom</option>
                      {exwDeliveryOptions.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-medium text-gray-700" title="Freight Destination">目的地</label>
                    <input
                      className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                      value={freightDestination}
                      onChange={(e) => setField('freightDestination', e.target.value)}
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-medium text-gray-700" title="Freight Cost">运费</label>
                    <input
                      type="number"
                      className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                      value={freightCost}
                      onChange={(e) => setField('freightCost', Number(e.target.value))}
                    />
                  </div>
                </>
              ) : (
                <>
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-medium text-gray-700" title="Freight Destination">目的地</label>
                    <input
                      className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                      value={freightDestination}
                      onChange={(e) => setField('freightDestination', e.target.value)}
                    />
                    {(quotationType === 'CIF' || quotationType === 'CFR') && country && availableDestinationPorts.length > 0 && (
                      <select
                        className="mt-2 block w-full rounded-md border border-gray-300 bg-white p-2 text-sm text-gray-700 shadow-sm"
                        value={availableDestinationPorts.includes(freightDestination) ? freightDestination : ''}
                        onChange={(e) => e.target.value && setField('freightDestination', e.target.value)}
                      >
                        <option value="">选择{country}主要港口</option>
                        {availableDestinationPorts.map((port) => (
                          <option key={port} value={port}>{port}</option>
                        ))}
                      </select>
                    )}
                  </div>
                  {quotationType === 'FOB' && (
                    <div className="sm:col-span-2">
                      <label htmlFor="fob-freight-label" className="block text-sm font-medium text-gray-700">FOB 运费说明（可选）</label>
                      <input
                        id="fob-freight-label"
                        className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                        placeholder={formatFreightText(localizedFreightDestination(freightDestination, language), t.freight)}
                        value={fobFreightLabel}
                        onChange={(e) => setField('fobFreightLabel', e.target.value)}
                      />
                    </div>
                  )}
                  {quotationType === 'CIF' && (
                    <div className="sm:col-span-2">
                      <span className="block text-sm font-medium text-gray-700">CIF 价格显示方式</span>
                      <div className="mt-1 grid grid-cols-2 rounded-md border border-gray-300 bg-gray-50 p-1" role="group" aria-label="CIF 价格显示方式">
                        <button
                          type="button"
                          aria-pressed={cifPriceDisplay === 'total'}
                          onClick={() => handleCifPriceDisplayChange('total')}
                          className={`rounded px-3 py-2 text-sm font-medium ${cifPriceDisplay === 'total' ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600'}`}
                        >
                          CIF 总价（原格式）
                        </button>
                        <button
                          type="button"
                          aria-pressed={cifPriceDisplay === 'fob-breakdown'}
                          onClick={() => handleCifPriceDisplayChange('fob-breakdown')}
                          className={`rounded px-3 py-2 text-sm font-medium ${cifPriceDisplay === 'fob-breakdown' ? 'bg-white text-blue-700 shadow-sm' : 'text-gray-600'}`}
                        >
                          FOB + 海运保险明细
                        </button>
                      </div>
                    </div>
                  )}
                  {usesCifBreakdown ? (
                    <>
                      <div>
                        <label className="block text-sm font-medium text-gray-700" title="FOB Shanghai Local Charge">FOB 上海本地费用</label>
                        <input
                          type="number"
                          className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                          value={fobShanghaiLocalCost}
                          onChange={(e) => setField('fobShanghaiLocalCost', Number(e.target.value))}
                        />
                      </div>
                      <div>
                        <label className="block text-sm font-medium text-gray-700" title="Ocean Freight & Insurance">海运费和保险费</label>
                        <input
                          type="number"
                          className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                          value={cifFreightInsurance}
                          onChange={(e) => setField('cifFreightInsurance', Number(e.target.value))}
                        />
                      </div>
                    </>
                  ) : (
                    <div className="sm:col-span-2">
                      <label className="block text-sm font-medium text-gray-700" title="Freight Cost">运费</label>
                      <input
                        type="number"
                        className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                        value={freightCost}
                        onChange={(e) => setField('freightCost', Number(e.target.value))}
                      />
                    </div>
                  )}
                </>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700" title="Target Currency">目标货币</label>
                <select
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                  value={targetCurrency}
                  onChange={(e) => setField('targetCurrency', e.target.value)}
                >
                  <option value="-">-</option>
                  <option>NGN</option>
                  <option>GHS</option>
                  <option value="XOF">XOF（西非法郎）</option>
                  <option>CNY</option>
                  <option>USD</option>
                  <option>AUD</option>
                </select>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700" title="Exchange Rate">汇率</label>
                <input
                  type="number"
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                  value={exchangeRate}
                  step="0.01"
                  min="0.01"
                  inputMode="decimal"
                  onChange={(e) => setField('exchangeRate', Number(e.target.value))}
                />
                {targetCurrency !== 'USD' && targetCurrency !== '-' && (
                  <div className="mt-2 text-xs text-gray-500">
                    <span>1 USD = {exchangeRate} {targetCurrency} · 手动核价</span>
                    <a
                      href={`https://www.xe.com/currencyconverter/convert/?Amount=1&From=USD&To=${encodeURIComponent(targetCurrency)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 block text-blue-700 underline"
                    >市场汇率参考（Xe）</a>
                  </div>
                )}
                {targetCurrency !== 'USD' && targetCurrency !== '-' && (
                  <button
                    type="button"
                    onClick={roundTargetCurrencyTotal}
                    className="mt-2 inline-flex items-center justify-center rounded-md bg-slate-800 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-700"
                  >
                    取整目标货币
                  </button>
                )}
              </div>
            </div>

            <h3 className="text-lg font-semibold mt-6 mb-4 border-t pt-4" title="Terms & Validity">条款与有效期</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-sm font-medium text-gray-700" title="Delivery (days)">交货期 (天)</label>
                <input
                  type="number"
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                  value={deliveryDays}
                  onChange={(e) => setField('deliveryDays', Number(e.target.value))}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700" title="Warranty (months)">质保期 (月)</label>
                <input
                  type="number"
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                  value={warrantyMonths}
                  onChange={(e) => setField('warrantyMonths', Number(e.target.value))}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700" title="Warranty Text">质保条款文字</label>
                <select
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm bg-white"
                  value=""
                  onChange={(e) => {
                    const selectedValue = e.target.value;
                    if (!selectedValue) return;
                    setField(
                      'warrantyText',
                      selectedValue === 'default'
                        ? `${warrantyMonths || 12} months from the date the goods depart from the port of shipment.`
                        : selectedValue
                    );
                  }}
                >
                  <option value="">选择质保模板</option>
                  {warrantyTextOptions.map((option) => (
                    <option key={option.label} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <input
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                  value={warrantyText}
                  onChange={(e) => setField('warrantyText', e.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700" title="Payment Term">付款方式</label>
                <select
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm bg-white"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) setField('paymentTerm', e.target.value);
                  }}
                >
                  <option value="">选择付款方式模板</option>
                  {paymentTermOptions.map((option) => (
                    <option key={option.label} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
                <textarea
                  rows={3}
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm resize-y"
                  value={paymentTerm}
                  onChange={(e) => setField('paymentTerm', e.target.value)}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700" title="Price Validity (days)">价格有效期 (天)</label>
                <input
                  type="number"
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                  value={priceValidityDays}
                  onChange={(e) => setField('priceValidityDays', e.target.value)}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700" title="Exchange Rate Basis (vs. RMB)">汇率基准 (对人民币)</label>
                <select
                  aria-label="汇率参考银行"
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                  value={exchangeRateBank}
                  onChange={(e) => setField('exchangeRateBank', e.target.value)}
                >
                  <option value="szrcb">苏州农商行汇买价 - 0.05（默认）</option>
                  <option value="boc">中国银行现汇买入价 - 0.05</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm"
                  value={exchangeRateBasis}
                  onChange={(e) => setField('exchangeRateBasis', e.target.value)}
                />
                <p className="mt-1 text-xs leading-5 text-gray-500">
                  自动参考：
                  <a
                    href={exchangeRateBank === 'boc' ? 'https://www.boc.cn/sourcedb/whpj/' : 'https://www.szrcb.com/szrcb/bjfw/whpj/index.shtml'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-indigo-600 hover:underline"
                  >
                    {exchangeRateBasisSource}
                  </a>
                  {exchangeRateBasisMarketRate
                    ? `（现汇买入价 ${exchangeRateBasisMarketRate.toFixed(2)}`
                    : ''}
                  {exchangeRateBasisMarketRate && exchangeRateBasisUpdatedAt
                    ? `，更新 ${exchangeRateBasisUpdatedAt}）`
                    : exchangeRateBasisMarketRate
                      ? '）'
                      : ''}
                </p>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-sm font-medium text-gray-700" title="Remarks">备注（项目特殊要求）</label>
                <textarea
                  rows={3}
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm resize-y"
                  value={quoteRemarks}
                  onChange={(e) => setField('quoteRemarks', e.target.value)}
                  placeholder="Special project requirements or notes..."
                />
              </div>
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between gap-3">
                  <label className="block text-sm font-medium text-gray-700" title="Compliance Standard">符合标准</label>
                  <label className="flex items-center gap-2 text-sm text-gray-600 whitespace-nowrap">
                    <input
                      type="checkbox"
                      className="h-4 w-4 text-indigo-600"
                      checked={shouldShowCertificationStandard}
                      onChange={(e) => setField('showCertificationStandard', e.target.checked)}
                    />
                    Show in quotation / 显示
                  </label>
                </div>
                <select
                  className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm disabled:bg-gray-100 disabled:text-gray-500"
                  value={selectedCertificationStandard}
                  onChange={(e) => setField('certificationStandard', e.target.value)}
                  disabled={!shouldShowCertificationStandard}
                >
                  <option value="CE Certification">CE Certification</option>
                  <option value="EAC Certification">EAC Certification</option>
                </select>
              </div>
            </div>

            {/* Optional Additional Items — above elevator specs */}
            <h3 className="text-lg font-semibold mt-6 mb-4 border-t pt-4" title="Additional Items (Optional)">附加项目（可选）</h3>

            {/* Shaft Frame Row */}
            <div className="border border-gray-200 rounded-md p-3 mb-3">
              <div className="flex items-center gap-2 mb-2">
                <input
                  type="checkbox"
                  id="shaftFrameEnabled"
                  checked={shaftFrame.enabled}
                  onChange={(e) => setField('shaftFrame', { ...shaftFrame, enabled: e.target.checked })}
                  className="h-4 w-4 rounded border-gray-300 text-indigo-600"
                />
                <label htmlFor="shaftFrameEnabled" className="text-sm font-medium text-gray-700">
                  Row 1: Shaft Frame<span className="ml-1 text-xs text-gray-500">井道框架</span>
                </label>
              </div>
              {shaftFrame.enabled && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2">
                  <label className="sm:col-span-3 text-xs font-medium text-gray-600">
                    所属电梯 / Elevator
                    <select value={optionalItemOwner(shaftFrame, elevators) ?? ''}
                      onChange={(e) => setField('shaftFrame', { ...shaftFrame, elevatorId: Number(e.target.value) })}
                      className="mt-1 block w-full p-2 border border-gray-300 rounded-md text-sm">
                      {elevators.map((elevator) => <option key={elevator.id} value={elevator.id}>{elevator.title || `Elevator #L${elevator.id}`} - {elevator.description}</option>)}
                    </select>
                  </label>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-gray-600" title="Description">描述</label>
                    <input
                      value={shaftFrame.text}
                      onChange={(e) => setField('shaftFrame', { ...shaftFrame, text: e.target.value })}
                      className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600" title="Qty">数量</label>
                    <input
                      type="number"
                      value={shaftFrame.qty ?? 1}
                      onChange={(e) => setField('shaftFrame', { ...shaftFrame, qty: Number(e.target.value) })}
                      className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600" title="Price (USD)">价格</label>
                    <input
                      type="number"
                      value={shaftFrame.price}
                      onChange={(e) => setField('shaftFrame', { ...shaftFrame, price: Number(e.target.value) })}
                      className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm text-sm"
                    />
                  </div>
                  <div className="sm:col-span-3 mt-2 rounded-md border border-blue-100 bg-blue-50/60 p-3">
                    <div className="mb-2 flex items-center justify-between gap-3">
                      <div>
                        <h4 className="text-sm font-semibold text-gray-800" title="Shaft Frame Calculator">井道框架计算器</h4>
                        <p className="text-xs text-gray-500">Formula: glass area × ¥250/m² + frame height × rate, converted by USD = RMB basis.</p>
                      </div>
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setField('shaftFrame', {
                            ...shaftFrame,
                            enabled: true,
                            text: shaftFrameEstimate.description,
                            price: shaftFrameEstimate.frameCostUsd,
                          })}
                          className="rounded-md bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                        >
                          Apply Frame to Row 1
                        </button>
                        <button
                          type="button"
                          onClick={() => setField('temperedGlass', {
                            ...temperedGlass,
                            enabled: true,
                            text: `10mm Tempered Glass ${shaftFrameEstimate.glassArea.toFixed(1)} m²`,
                            price: shaftFrameEstimate.glassCostUsd,
                          })}
                          className="rounded-md bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                        >
                          Apply Glass to Row 2
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                      <label className="text-xs font-medium text-gray-600">
                        Width (mm)<span className="ml-1 text-gray-400">宽</span>
                        <input
                          type="number"
                          value={shaftFrameCalc.widthMm}
                          onChange={(e) => setShaftFrameCalc({ ...shaftFrameCalc, widthMm: Number(e.target.value) })}
                          className="mt-1 block w-full rounded-md border border-gray-300 p-2 text-sm shadow-sm"
                        />
                      </label>
                      <label className="text-xs font-medium text-gray-600">
                        Depth (mm)<span className="ml-1 text-gray-400">深</span>
                        <input
                          type="number"
                          value={shaftFrameCalc.depthMm}
                          onChange={(e) => setShaftFrameCalc({ ...shaftFrameCalc, depthMm: Number(e.target.value) })}
                          className="mt-1 block w-full rounded-md border border-gray-300 p-2 text-sm shadow-sm"
                        />
                      </label>
                      <label className="text-xs font-medium text-gray-600">
                        Height (m)<span className="ml-1 text-gray-400">高</span>
                        <input
                          type="number"
                          step="0.1"
                          value={shaftFrameCalc.heightM}
                          onChange={(e) => setShaftFrameCalc({ ...shaftFrameCalc, heightM: Number(e.target.value) })}
                          className="mt-1 block w-full rounded-md border border-gray-300 p-2 text-sm shadow-sm"
                        />
                      </label>
                      <label className="text-xs font-medium text-gray-600">
                        Frame<span className="ml-1 text-gray-400">框架</span>
                        <select
                          value={shaftFrameCalc.frameType}
                          onChange={(e) => setShaftFrameCalc({ ...shaftFrameCalc, frameType: e.target.value as 'aluminum' | 'steel' })}
                          className="mt-1 block w-full rounded-md border border-gray-300 p-2 text-sm shadow-sm"
                        >
                          <option value="aluminum">Aluminum ¥1800/m</option>
                          <option value="steel">Steel ¥1300/m</option>
                        </select>
                      </label>
                      <div className="rounded-md bg-white p-2 text-xs text-gray-700 shadow-sm">
                        <div>Charge height: <b>{shaftFrameEstimate.chargeHeight.toFixed(1)} m</b></div>
                        <div>Glass: <b>{shaftFrameEstimate.glassArea.toFixed(2)} m²</b></div>
                        <div>Glass Cost: <b>¥{Math.round(shaftFrameEstimate.glassCostRmb).toLocaleString()}</b> <span className="text-gray-500">/ ${shaftFrameEstimate.glassCostUsd.toLocaleString()}</span></div>
                        <div>Frame Cost: <b>¥{Math.round(shaftFrameEstimate.frameCostRmb).toLocaleString()}</b> <span className="text-gray-500">/ ${shaftFrameEstimate.frameCostUsd.toLocaleString()}</span></div>
                        <div className="mt-1 border-t border-gray-200 pt-1">Total: <b>¥{Math.round(shaftFrameEstimate.totalRmb).toLocaleString()}</b></div>
                        <div>USD: <b>${shaftFrameEstimate.totalUsd.toLocaleString()}</b></div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Tempered Glass Row */}
            <div className="border border-gray-200 rounded-md p-3 mb-3">
              <div className="flex items-center gap-2 mb-2">
                <input
                  type="checkbox"
                  id="temperedGlassEnabled"
                  checked={temperedGlass.enabled}
                  onChange={(e) => setField('temperedGlass', { ...temperedGlass, enabled: e.target.checked })}
                  className="h-4 w-4 rounded border-gray-300 text-indigo-600"
                />
                <label htmlFor="temperedGlassEnabled" className="text-sm font-medium text-gray-700">
                  Row 2: Tempered Glass<span className="ml-1 text-xs text-gray-500">钢化玻璃</span>
                </label>
              </div>
              {temperedGlass.enabled && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2">
                  <label className="sm:col-span-3 text-xs font-medium text-gray-600">
                    所属电梯 / Elevator
                    <select value={optionalItemOwner(temperedGlass, elevators) ?? ''}
                      onChange={(e) => setField('temperedGlass', { ...temperedGlass, elevatorId: Number(e.target.value) })}
                      className="mt-1 block w-full p-2 border border-gray-300 rounded-md text-sm">
                      {elevators.map((elevator) => <option key={elevator.id} value={elevator.id}>{elevator.title || `Elevator #L${elevator.id}`} - {elevator.description}</option>)}
                    </select>
                  </label>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-gray-600" title="Description">描述</label>
                    <input
                      value={temperedGlass.text}
                      onChange={(e) => setField('temperedGlass', { ...temperedGlass, text: e.target.value })}
                      className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600" title="Qty">数量</label>
                    <input
                      type="number"
                      value={temperedGlass.qty ?? 1}
                      onChange={(e) => setField('temperedGlass', { ...temperedGlass, qty: Number(e.target.value) })}
                      className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600" title="Price (USD)">价格</label>
                    <input
                      type="number"
                      value={temperedGlass.price}
                      onChange={(e) => setField('temperedGlass', { ...temperedGlass, price: Number(e.target.value) })}
                      className="mt-1 block w-full p-2 border border-gray-300 rounded-md shadow-sm text-sm"
                    />
                  </div>
                </div>
              )}
            </div>

            {([
              ['installationFee', 'Installation Fee 安装费', installationFee],
              ['firstYearMaintenance', 'First-Year Repair and Maintenance 第一年维修保养费', firstYearMaintenance],
            ] as const).map(([key, label, item]) => (
              <div key={key} className="mt-3 border border-gray-200 rounded-md p-3">
                <label className="flex items-center gap-2 text-sm font-medium text-gray-700">
                  <input type="checkbox" checked={item.enabled} onChange={e => setField(key, { ...item, enabled: e.target.checked, elevatorId: optionalItemOwner(item, elevators) })} />
                  {label}
                </label>
                {item.enabled && <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mt-2">
                  <label className="sm:col-span-3 text-xs text-gray-600">所属电梯 / Elevator
                    <select className="mt-1 block w-full p-2 border border-gray-300 rounded-md text-sm" value={optionalItemOwner(item, elevators) ?? ''} onChange={e => setField(key, { ...item, elevatorId: Number(e.target.value) })}>
                      {elevators.map(elevator => <option key={elevator.id} value={elevator.id}>{elevator.title || `Elevator #L${elevator.id}`} - {elevator.description}</option>)}
                    </select>
                  </label>
                  <label className="sm:col-span-3 text-xs text-gray-600">Description 描述
                    <input className="mt-1 block w-full p-2 border border-gray-300 rounded-md text-sm" value={item.text} onChange={e => setField(key, { ...item, text: e.target.value })} />
                  </label>
                  <label className="text-xs text-gray-600">Quantity 数量
                    <input type="number" min="0" className="mt-1 block w-full p-2 border border-gray-300 rounded-md text-sm" value={item.qty} onChange={e => setField(key, { ...item, qty: Math.max(0, Number(e.target.value)) })} />
                  </label>
                  <label className="text-xs text-gray-600">Unit Price (USD) 单价
                    <input type="number" min="0" step="0.01" className="mt-1 block w-full p-2 border border-gray-300 rounded-md text-sm" value={item.price} onChange={e => setField(key, { ...item, price: Math.max(0, Number(e.target.value)) })} />
                  </label>
                </div>}
              </div>
            ))}
            </>}

            {/* Output Options */}
            <h3 className="text-lg font-semibold mt-6 mb-3 border-t pt-4" title="Print Options">打印选项</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="flex items-center gap-2 border border-gray-200 rounded-md p-3 text-sm font-medium text-gray-700">
                <input
                  type="checkbox"
                  checked={showPartList}
                  onChange={(e) => setField('showPartList', e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-indigo-600"
                />
                Part List<span className="text-xs font-normal text-gray-500">配件清单</span>
              </label>
              <label className="flex items-center gap-2 border border-gray-200 rounded-md p-3 text-sm font-medium text-gray-700">
                <input
                  type="checkbox"
                  checked={showFunctionList}
                  onChange={(e) => setField('showFunctionList', e.target.checked)}
                  className="h-4 w-4 rounded border-gray-300 text-indigo-600"
                />
                Function List<span className="text-xs font-normal text-gray-500">功能清单</span>
              </label>
            </div>

            {elevators.map((elevator) => (
              <ElevatorForm key={elevator.id} elevator={elevator} country={country} documentMode={documentMode} showCommercialFields={showCommercialContent} onSectionFocus={(section: string) => setFocusedSection(`${section}-${elevator.id}`)} />
            ))}
            <button onClick={addElevator} className="mt-4 w-full p-2 bg-green-500 text-white rounded-md hover:bg-green-600">+ 添加电梯</button>

            {/* Part List Editor */}
            {hasDumbwaiter && <DumbwaiterConfiguration parts={true} functions={true} />}
            {hasOtherLift && <>
            <h3 className="text-lg font-semibold mt-6 mb-3 border-t pt-4" title="Part List">零部件清单</h3>
            <div className="mb-3">
              <label className="block text-sm font-medium text-gray-700" title="Part List Template">配置表模板</label>
              <select
                className="mt-1 block w-full rounded-md border border-gray-300 bg-white p-2 text-sm text-gray-700 shadow-sm"
                value={partListTemplate || 'standard'}
                onChange={(e) => setPartListTemplate(e.target.value as 'standard' | 'platform' | 'both')}
              >
                <option value="standard">Standard Elevator 标准电梯</option>
                <option value="platform">Platform Lift 平台梯</option>
                <option value="both">Standard + Platform 标准电梯和平台梯</option>
              </select>
            </div>
            <div className="space-y-5">
              {partListGroups.map((group) => (
              <div key={group.key} className="overflow-x-auto">
                {partListTemplate === 'both' && <h4 className="mb-2 text-sm font-semibold text-gray-700">{group.title}</h4>}
              <table className="w-full text-sm border-collapse">
                <thead>
                  {group.isPlatform ? (
                    <tr className="bg-gray-100">
                      <th className="text-left p-2 border border-gray-300 w-16">No.</th>
                      <th className="text-left p-2 border border-gray-300">Category / 类别</th>
                      <th className="text-left p-2 border border-gray-300">Component / 名称</th>
                      <th className="text-left p-2 border border-gray-300">Brand / 品牌</th>
                    </tr>
                  ) : (
                    <tr className="bg-gray-100">
                      <th className="text-left p-2 border border-gray-300 w-1/2">Part / 零部件</th>
                      <th className="text-left p-2 border border-gray-300">Brand / 品牌</th>
                      <th className="text-left p-2 border border-gray-300">Origin / 产地</th>
                    </tr>
                  )}
                </thead>
                <tbody>
                  {group.rows.map(row =>
                    row.type === 'section' ? (
                      <tr key={row.id} className="bg-gray-50">
                        <td colSpan={group.isPlatform ? 4 : 3} className="p-2 border border-gray-300 font-semibold text-gray-700">{row.label}</td>
                      </tr>
                    ) : group.isPlatform ? (
                      <tr key={row.id}>
                        <td className="p-1 border border-gray-300">
                          <input
                            value={row.no || ''}
                            onChange={(e) => updatePartListItem(row.id, 'no', e.target.value)}
                            className="w-full p-1 border border-gray-200 rounded text-sm focus:outline-none focus:border-blue-400"
                          />
                        </td>
                        <td className="p-1 border border-gray-300">
                          <input
                            value={row.category || ''}
                            onChange={(e) => updatePartListItem(row.id, 'category', e.target.value)}
                            className="w-full p-1 border border-gray-200 rounded text-sm focus:outline-none focus:border-blue-400"
                          />
                        </td>
                        <td className="p-1 border border-gray-300">
                          <input
                            value={row.label}
                            onChange={(e) => updatePartListItem(row.id, 'label', e.target.value)}
                            className="w-full p-1 border border-gray-200 rounded text-sm focus:outline-none focus:border-blue-400"
                          />
                        </td>
                        <td className="p-1 border border-gray-300">
                          <input
                            value={row.brand}
                            onChange={(e) => updatePartListItem(row.id, 'brand', e.target.value)}
                            className="w-full p-1 border border-gray-200 rounded text-sm focus:outline-none focus:border-blue-400"
                          />
                        </td>
                      </tr>
                    ) : (
                      <tr key={row.id}>
                        <td className="p-2 border border-gray-300 text-gray-600">{row.label}</td>
                        <td className="p-1 border border-gray-300">
                          <input
                            value={row.brand}
                            onChange={(e) => updatePartListItem(row.id, 'brand', e.target.value)}
                            className="w-full p-1 border border-gray-200 rounded text-sm focus:outline-none focus:border-blue-400"
                          />
                        </td>
                        <td className="p-1 border border-gray-300">
                          <input
                            value={row.origin}
                            onChange={(e) => updatePartListItem(row.id, 'origin', e.target.value)}
                            className="w-full p-1 border border-gray-200 rounded text-sm focus:outline-none focus:border-blue-400"
                          />
                        </td>
                      </tr>
                    )
                  )}
                </tbody>
              </table>
              </div>
              ))}
            </div>
            </>}
          </div>

          {/* Right Side - Preview */}
          <div className="w-full md:w-1/2 sticky top-4 h-screen overflow-y-auto print-only-full-width">
            <div className="w-full p-4 bg-white rounded-lg shadow-md">
              <Header />
              <div className="p-4">
                <h2 className="text-2xl font-bold mb-4 border-b pb-2">{isProposal ? (language === 'zh' ? '参数方案' : language === 'zh-en' ? 'Technical Proposal / 参数方案' : 'Technical Proposal') : t.quotation}</h2>
                <div className="space-y-2">
                  <p><span className="font-semibold">{t.company}:</span> {companyName}</p>
                  {shouldShowRuc && <p><span className="font-semibold">RUC:</span> {ruc}</p>}
                  <p><span className="font-semibold">{isProposal ? (language === 'zh' ? '方案编号' : language === 'zh-en' ? 'Proposal No / 方案编号' : 'Proposal No') : t.quotationNo}:</span> {quotationNo}</p>
                  <p><span className="font-semibold">{t.projectName}:</span> {projectName}</p>
                  {showCommercialContent && <p><span className="font-semibold">{t.quotationType}:</span> {quotationType}</p>}
                </div>

                {showCommercialContent && <div className="mt-4 pt-4 border-t overflow-x-auto">
                  <h3 className="text-lg font-semibold mb-2">{t.priceTitle}</h3>
                  <table className="w-full text-sm text-left printable-table border-collapse">
                    <thead className="bg-gray-200">
                      <tr>
                        <th className="p-2 border border-gray-400">{t.colDescription}</th>
                        <th className="p-2 border border-gray-400">{t.colSpecs}</th>
                        <th className="p-2 border border-gray-400 text-center">{t.colQty}</th>
                        <th className="p-2 border border-gray-400 text-right">{t.colUnitPrice}</th>
                        <th className="p-2 border border-gray-400 text-right">{t.colTotalPrice}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {elevators.map(elevator => (
                        <Fragment key={elevator.id}>
                        <tr key={elevator.id}>
                          <td className="p-2 border border-gray-400 align-top whitespace-pre-wrap">{elevator.description}</td>
                          <td className="p-2 border border-gray-400 align-top">
                            <div>{elevator.type}</div>
                            <div>{elevator.capacity}KG</div>
                            <div>{elevator.speed} M/S</div>
                            <div>{elevator.floorsStops}</div>
                            {elevator.machineRoom && <div>{elevator.machineRoom}</div>}
                          </td>
                          <td className="p-2 border border-gray-400 align-top text-center">{elevator.qty}</td>
                          <td className="p-2 border border-gray-400 align-top text-right">{Number(elevator.unitPrice).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</td>
                          <td className="p-2 border border-gray-400 align-top text-right">{(Number(elevator.unitPrice) * Number(elevator.qty)).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</td>
                        </tr>
                      {shaftFrame.enabled && optionalItemOwner(shaftFrame, elevators) === elevator.id && (
                        <tr>
                          <td colSpan={2} className="p-2 border border-gray-400">{shaftFrame.text}</td>
                          <td className="p-2 border border-gray-400 text-center">{shaftFrame.qty ?? 1}</td>
                          <td className="p-2 border border-gray-400 text-right">
                            {shaftFrame.price > 0 ? shaftFrame.price.toLocaleString('en-US', { style: 'currency', currency: 'USD' }) : '-'}
                          </td>
                          <td className="p-2 border border-gray-400 text-right">
                            {shaftFrame.price > 0 ? ((Number(shaftFrame.price) || 0) * (Number(shaftFrame.qty) || 0)).toLocaleString('en-US', { style: 'currency', currency: 'USD' }) : '-'}
                          </td>
                        </tr>
                      )}
                      {temperedGlass.enabled && optionalItemOwner(temperedGlass, elevators) === elevator.id && (
                        <tr>
                          <td colSpan={2} className="p-2 border border-gray-400">{temperedGlass.text}</td>
                          <td className="p-2 border border-gray-400 text-center">{temperedGlass.qty ?? 1}</td>
                          <td className="p-2 border border-gray-400 text-right">
                            {temperedGlass.price > 0 ? temperedGlass.price.toLocaleString('en-US', { style: 'currency', currency: 'USD' }) : '-'}
                          </td>
                          <td className="p-2 border border-gray-400 text-right">
                            {temperedGlass.price > 0 ? ((Number(temperedGlass.price) || 0) * (Number(temperedGlass.qty) || 0)).toLocaleString('en-US', { style: 'currency', currency: 'USD' }) : '-'}
                          </td>
                        </tr>
                      )}
                        {[installationFee, firstYearMaintenance].map((item, index) => item.enabled && optionalItemOwner(item, elevators) === elevator.id && (
                          <tr key={`service-${index}`}>
                            <td colSpan={2} className="p-2 border border-gray-400">{item.text}</td>
                            <td className="p-2 border border-gray-400 text-center">{item.qty}</td>
                            <td className="p-2 border border-gray-400 text-right">{Number(item.price).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</td>
                            <td className="p-2 border border-gray-400 text-right">{(Number(item.price) * Number(item.qty)).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</td>
                          </tr>
                        ))}
                        </Fragment>
                      ))}
                      {!shouldChargeFreight ? (
                        <tr>
                          <td colSpan={5} className="p-2 text-right font-semibold">{t.exwPickup}</td>
                        </tr>
                      ) : usesCifBreakdown ? (
                        <>
                          <tr>
                            <td colSpan={4} className="p-2 text-right font-semibold">{fobShanghaiLabel}:</td>
                            <td className="p-2 text-right">{fobShanghaiTotal.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</td>
                          </tr>
                          <tr>
                            <td colSpan={4} className="p-2 text-right font-semibold">{oceanFreightInsuranceLabel}:</td>
                            <td className="p-2 text-right">{Number(cifFreightInsurance).toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</td>
                          </tr>
                        </>
                      ) : (
                        <tr>
                          <td colSpan={4} className="p-2 text-right font-semibold break-words">{quoteFreightLabel(quotationType, fobFreightLabel, formatFreightText(localizedFreightDestination(freightDestination, language), t.freight))}</td>
                          <td className="p-2 text-right">{freightCost.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</td>
                        </tr>
                      )}
                      <tr className="font-bold bg-gray-100">
                        <td colSpan={4} className="p-2 text-right">{usesCifBreakdown ? cifTotalLabel : t.totalAmount}</td>
                        <td className="p-2 text-right">{grandTotal.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}</td>
                      </tr>
                      {targetCurrency !== 'USD' && targetCurrency !== '-' && (
                        <tr className="font-bold">
                          <td colSpan={4} className="p-2 text-right">=</td>
                          <td className="p-2 text-right">{formatTargetCurrency(convertedTotal)}</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>}

                {showCommercialContent && (language === 'zh-en' ? (
                  <div className="mt-4 pt-4 border-t text-sm space-y-3">
                    <div>
                      <p className="font-semibold">I. Delivery/交货期:</p>
                      <p className="ml-8 whitespace-pre-wrap">{zhEnDeliveryText}</p>
                    </div>
                    <div>
                      <p className="font-semibold">II. Payment term / 付款方式:</p>
                      <p className="ml-8 whitespace-pre-wrap">{paymentTerm}</p>
                    </div>
                    <div>
                      <p className="font-semibold">III. Warranty/质保:</p>
                      <p className="ml-8 whitespace-pre-wrap">{warrantyText || `${warrantyMonths} months from the date the goods depart from the port of shipment.`}</p>
                    </div>
                    <div>
                      <p className="font-semibold">IV. Price validity / 报价有效期:</p>
                      <p className="ml-8 whitespace-pre-wrap">{zhEnPriceValidityText}</p>
                    </div>
                    {quoteRemarks?.trim() && (
                      <div>
                        <p className="font-semibold">Remarks / 备注:</p>
                        <p className="ml-8 whitespace-pre-wrap">{quoteRemarks}</p>
                      </div>
                    )}
                    {shouldShowCertificationStandard && (
                      <p><span className="font-semibold">V. Compliance standard / 符合标准:</span> {selectedCertificationStandard}</p>
                    )}
                  </div>
                ) : (
                  <div className="mt-4 pt-4 border-t text-sm space-y-1">
                    <p><span className="font-semibold">{t.delivery}</span> {deliveryDays} {t.deliverySuffix}</p>
                    <p className="whitespace-pre-wrap"><span className="font-semibold">{t.paymentTerm}</span> {paymentTerm}</p>
                    <p><span className="font-semibold">{t.warranty}</span> {warrantyText || `${warrantyMonths} ${t.warrantySuffix}`}</p>
                    <p><span className="font-semibold">{t.priceValidity}</span> {priceValidityDays} {t.days} {validityUntilDate && `(${t.until} ${validityUntilDate})`}, based on 1 USD = {exchangeRateBasis} RMB.</p>
                    {quoteRemarks?.trim() && (
                      <p className="whitespace-pre-wrap"><span className="font-semibold">{t.remarks}</span> {quoteRemarks}</p>
                    )}
                    {shouldShowCertificationStandard && (
                      <p><span className="font-semibold">{t.complianceStandard}</span> {selectedCertificationStandard}</p>
                    )}
                  </div>
                ))}

                <div className="mt-4 pt-4 border-t break-before-page">
                  <h3 className="text-lg font-semibold mb-2">{t.specificationsTitle}</h3>
                  {elevators.map((elevator, index) => (
                    <div key={elevator.id}>
                      {/* Specifications Section */}
                      <div className={index > 0 ? 'break-before-page' : ''}>
                        <h4 className="text-md font-semibold mt-4 text-gray-700 print-elevator-header">{elevator.title || t.elevatorHeader(elevator.id)}</h4>
                        <div className="text-sm">
                          <div className="break-inside-avoid">
                            <h4 id={`preview-basic-spec-${elevator.id}`} className={`text-md font-semibold mt-2 border-b px-2 py-1 ${focusedSection === `basic-spec-${elevator.id}` ? 'bg-yellow-200' : 'bg-gray-100'}`}>{t.secBasic}</h4>
                            {renderSpec(t.specDescription, elevator.description)}
                            {renderSpec(t.specType, elevator.type)}
                            {renderSpec(t.specCapacity, elevator.capacity)}
                            {renderSpec(t.specSpeed, elevator.speed)}
                            {renderSpec(t.specFloors, elevator.floorsStops)}
                            {renderSpec(t.specControl, elevator.controlSystem)}
                            {renderSpec(t.specServing, elevator.servingFloors)}
                            {renderSpec(t.specEntrances, elevator.entrances)}
                            {renderSpec(t.specPower, elevator.powerVoltage)}
                            {renderSpec(t.specLighting, elevator.lightingVoltage)}
                            {renderSpec(t.specFrequency, elevator.frequency)}
                            {renderSpec(t.specDrive, elevator.driveSystem)}
                          </div>
                          <div className="break-inside-avoid">
                            <h4 id={`preview-hoistway-spec-${elevator.id}`} className={`text-md font-semibold mt-4 border-b px-2 py-1 ${focusedSection === `hoistway-spec-${elevator.id}` ? 'bg-yellow-200' : 'bg-gray-100'}`}>{t.secHoistway}</h4>
                            {renderSpec(t.specShaftConst, elevator.shaftConstruction)}
                            {renderSpec(t.specTravel, elevator.travel)}
                            {renderSpec(t.specHeadroom, elevator.headroom)}
                            {renderSpec(t.specPit, elevator.pitDepth)}
                            {renderSpec(t.specShaftSize, elevator.shaftSize)}
                            {elevator.machineRoom === 'MR' && renderSpec(t.specMachineRoom, elevator.machineRoomSize)}
                          </div>
                          <div className="break-inside-avoid">
                            <h4 id={`preview-car-spec-${elevator.id}`} className={`text-md font-semibold mt-4 border-b px-2 py-1 ${focusedSection === `car-spec-${elevator.id}` ? 'bg-yellow-200' : 'bg-gray-100'}`}>{t.secCar}</h4>
                            {renderSpec(t.specCopPlate, elevator.copPlate)}
                            {renderSpec(t.specCarDim, elevator.carNetDimension)}
                            {renderSpec(t.specCeiling, elevator.carCeiling)}
                            {renderSpec(t.specCarFloor, elevator.carFloor)}
                            {shouldShowHandrailInQuote(elevator) && renderSpec(t.specHandrail, elevator.carHandrail)}
                            {renderSpec(t.specWallLeft, elevator.carWall.left)}
                            {renderSpec(t.specWallRight, elevator.carWall.right)}
                            {renderSpec(t.specWallRear, elevator.carWall.rear)}
                          </div>
                          <div className="break-inside-avoid">
                            <h4 id={`preview-door-spec-${elevator.id}`} className={`text-md font-semibold mt-4 border-b px-2 py-1 ${focusedSection === `door-spec-${elevator.id}` ? 'bg-yellow-200' : 'bg-gray-100'}`}>{t.secDoor}</h4>
                            {renderSpec(t.specDoorType, elevator.doorOpeningType)}
                            {renderSpec(t.specDoorSize, elevator.doorOpeningSize)}
                            {renderSpec(t.specDoorHeader, elevator.doorHeaderType)}
                            {renderSpec(language === 'zh' ? '地坎类型' : 'Door Sill', elevator.doorSill ?? 'Aluminum Alloy')}
                            {elevator.fireRatedDoors && renderSpec(language === 'zh' ? '层门防火等级' : 'Landing Door Fire Rating', elevator.doorFireRating ?? 'E30')}
                            {renderSpec(t.specDoor1st, elevator.firstFloorDoor)}
                            {renderSpec(t.specDoorOther, elevator.otherFloorsDoor)}
                            {renderSpec(t.specDoorJambBase, elevator.baseFloorJamb ?? 'Standard Narrow Jamb')}
                            {renderSpec(t.specDoorJambOther, elevator.otherFloorsJamb ?? 'Standard Narrow Jamb')}
                          </div>
                          <div className="break-inside-avoid">
                            <h4 id={`preview-function-spec-${elevator.id}`} className={`text-md font-semibold mt-4 border-b px-2 py-1 ${focusedSection === `function-spec-${elevator.id}` ? 'bg-yellow-200' : 'bg-gray-100'}`}>{t.secFunction}</h4>
                            {renderSpec(isDumbwaiter(elevator) ? t.lop : t.specCopLop, elevator.copLop)}
                            {elevator.otherFunctions.map((func: any) =>
                              func.checked && renderSpec(translateValue(func.name), t.specIncluded)
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Cabin Effect Page */}
                      <div className="break-before-page p-4">
                        <h3 className="text-lg font-semibold mb-2 text-center bg-gray-200 p-2">{t.decorationTitle}</h3>
                        <p className="text-center text-sm text-gray-500 mb-2">{t.decorationNote}</p>
                        <div className="grid grid-cols-3 border-t border-l border-gray-400">
                          {isProposal ? (
                            <div className="col-span-3 grid" style={{ gridTemplateColumns: `repeat(${getProposalCabinCount(elevator)}, minmax(0, 1fr))` }}>
                              {Array.from({ length: getProposalCabinCount(elevator) }, (_, index) => (
                                <div key={`cabin-title-${index}`} className="font-bold text-center border-b border-r border-gray-400 p-1">
                                  {getProposalCabinCount(elevator) === 1 ? t.cabin : `${t.cabin} ${index + 1}`}
                                </div>
                              ))}
                              {[elevator.cabinEffect.cabinImage, elevator.cabinEffect.cabinImage2, elevator.cabinEffect.cabinImage3]
                                .slice(0, getProposalCabinCount(elevator))
                                .map((image, index) => (
                                  <div key={`cabin-image-${index}`} className="border-b border-r border-gray-400 p-2 flex items-center justify-center h-64">
                                    {image && <img src={image} alt={`Cabin ${index + 1}`} className="max-h-full max-w-full"/>}
                                  </div>
                                ))}
                            </div>
                          ) : isDumbwaiter(elevator) ? (
                            <div className="col-span-3 grid grid-cols-3">
                              <div className="col-span-2 font-bold text-center border-b border-r border-gray-400 p-1">{t.cabin}</div>
                              <div className="font-bold text-center border-b border-r border-gray-400 p-1">{t.lop}</div>
                              <div className="col-span-2 border-b border-r border-gray-400 p-2 flex items-center justify-center h-64">
                                {elevator.cabinEffect.cabinImage && <img src={elevator.cabinEffect.cabinImage} alt="Cabin" className="max-h-full max-w-full"/>}
                              </div>
                              <div className="border-b border-r border-gray-400 p-2 flex items-center justify-center h-64">
                                {elevator.cabinEffect.lopImage && <img src={elevator.cabinEffect.lopImage} alt="LOP" className="max-h-full max-w-full"/>}
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="font-bold text-center border-b border-r border-gray-400 p-1">{t.cabin}</div>
                              <div className="font-bold text-center border-b border-r border-gray-400 p-1">{t.cop}</div>
                              <div className="font-bold text-center border-b border-r border-gray-400 p-1">{t.lop}</div>
                              <div className="border-b border-r border-gray-400 p-2 flex items-center justify-center h-64">
                                {elevator.cabinEffect.cabinImage && <img src={elevator.cabinEffect.cabinImage} alt="Cabin" className="max-h-full max-w-full"/>}
                              </div>
                              <div className="border-b border-r border-gray-400 p-2 flex items-center justify-center h-64">
                                {elevator.cabinEffect.copImage && <img src={elevator.cabinEffect.copImage} alt="COP" className="max-h-full max-w-full"/>}
                              </div>
                              <div className="border-b border-r border-gray-400 p-2 flex items-center justify-center h-64">
                                {elevator.cabinEffect.lopImage && <img src={elevator.cabinEffect.lopImage} alt="LOP" className="max-h-full max-w-full"/>}
                              </div>
                            </>
                          )}

                          {isProposal && isDumbwaiter(elevator) && <>
                            <div className="col-span-3 font-bold text-center border-b border-r border-gray-400 p-1">{t.lop}</div>
                            <div className="col-span-3 border-b border-r border-gray-400 p-2 flex items-center justify-center h-48">
                              {elevator.cabinEffect.lopImage && <img src={elevator.cabinEffect.lopImage} alt="LOP" className="max-h-full max-w-full"/>}
                            </div>
                          </>}
                          {isProposal && !isDumbwaiter(elevator) && <>
                            <div className="font-bold text-center border-b border-r border-gray-400 p-1">{t.cop}</div>
                            <div className="font-bold text-center border-b border-r border-gray-400 p-1">{t.lop}</div>
                            <div className="font-bold text-center border-b border-r border-gray-400 p-1">{t.copLogo}</div>
                            <div className="border-b border-r border-gray-400 p-2 flex items-center justify-center h-48">
                              {elevator.cabinEffect.copImage && <img src={elevator.cabinEffect.copImage} alt="COP" className="max-h-full max-w-full"/>}
                            </div>
                            <div className="border-b border-r border-gray-400 p-2 flex items-center justify-center h-48">
                              {elevator.cabinEffect.lopImage && <img src={elevator.cabinEffect.lopImage} alt="LOP" className="max-h-full max-w-full"/>}
                            </div>
                            <div className="border-b border-r border-gray-400 p-2 flex items-center justify-center h-48">
                              {elevator.cabinEffect.copLogo.type === 'image' && elevator.cabinEffect.copLogo.value ? <img src={elevator.cabinEffect.copLogo.value} alt="COP Logo" className="max-h-[70%] max-w-[70%]"/> : elevator.cabinEffect.copLogo.type === 'text' ? elevator.cabinEffect.copLogo.value : null}
                            </div>
                          </>}

                          {/* Row 2: Titles */}
                          <div className="font-bold text-center border-b border-r border-gray-400 p-1">{t.cellCeiling}</div>
                          <div className="font-bold text-center border-b border-r border-gray-400 p-1">{t.cellButton}</div>
                          <div className="font-bold text-center border-b border-r border-gray-400 p-1">{t.cellFloor}</div>

                          {/* Row 3: Descriptions */}
                  <div className="border-b border-r border-gray-400 p-2 flex items-center justify-center h-24 text-center">
                    {elevator.cabinEffect.ceiling.type === 'image' && elevator.cabinEffect.ceiling.value ? <img src={elevator.cabinEffect.ceiling.value} alt="Ceiling" className="max-h-full max-w-full"/> : elevator.cabinEffect.ceiling.type === 'text' ? elevator.cabinEffect.ceiling.value : null}
                  </div>
                  <div className="border-b border-r border-gray-400 p-2 flex items-center justify-center h-24 text-center">
                    {elevator.cabinEffect.button.type === 'image' && elevator.cabinEffect.button.value ? <img src={elevator.cabinEffect.button.value} alt="Button" className="max-h-full max-w-full"/> : elevator.cabinEffect.button.type === 'text' ? elevator.cabinEffect.button.value : null}
                  </div>
                  <div className="border-b border-r border-gray-400 p-2 flex items-center justify-center h-24 text-center">
                    {elevator.cabinEffect.floor.type === 'image' && elevator.cabinEffect.floor.value ? <img src={elevator.cabinEffect.floor.value} alt="Floor" className="max-h-full max-w-full"/> : elevator.cabinEffect.floor.type === 'text' ? elevator.cabinEffect.floor.value : null}
                  </div>

                  {/* Row 4: Titles */}
                  <div className={`font-bold text-center border-b border-r border-gray-400 p-1 ${isProposal || isDumbwaiter(elevator) ? (shouldShowHandrailInQuote(elevator) ? 'col-span-2' : 'col-span-3') : (!shouldShowHandrailInQuote(elevator) ? 'col-span-2' : '')}`}>{t.landingDoor}</div>
                  {shouldShowHandrailInQuote(elevator) && <div className="font-bold text-center border-b border-r border-gray-400 p-1">{t.handrail}</div>}
                  {!isProposal && !isDumbwaiter(elevator) && <div className="font-bold text-center border-b border-r border-gray-400 p-1">{t.copLogo}</div>}

                  {/* Row 5: Descriptions/Images */}
                  <div className={`border-b border-r border-gray-400 p-2 flex items-center justify-center h-48 ${isProposal || isDumbwaiter(elevator) ? (shouldShowHandrailInQuote(elevator) ? 'col-span-2' : 'col-span-3') : (!shouldShowHandrailInQuote(elevator) ? 'col-span-2' : '')}`}>
                    {elevator.cabinEffect.landingDoor.type === 'image' && elevator.cabinEffect.landingDoor.value ? <img src={elevator.cabinEffect.landingDoor.value} alt="Landing Door" className="max-h-full max-w-full"/> : elevator.cabinEffect.landingDoor.type === 'text' ? elevator.cabinEffect.landingDoor.value : null}
                  </div>
                  {shouldShowHandrailInQuote(elevator) && (
                    <div className="border-b border-r border-gray-400 p-2 flex items-center justify-center h-48 text-center">
                      {elevator.cabinEffect.handrail.type === 'image' && elevator.cabinEffect.handrail.value ? <img src={elevator.cabinEffect.handrail.value} alt="Handrail" className="max-h-full max-w-full"/> : elevator.cabinEffect.handrail.type === 'text' ? elevator.cabinEffect.handrail.value : null}
                    </div>
                  )}
                  {!isProposal && !isDumbwaiter(elevator) && <div className="border-b border-r border-gray-400 p-2 flex items-center justify-center h-48 text-center">
                    {elevator.cabinEffect.copLogo.type === 'image' && elevator.cabinEffect.copLogo.value ? <img src={elevator.cabinEffect.copLogo.value} alt="COP Logo" className="max-h-[70%] max-w-[70%]"/> : elevator.cabinEffect.copLogo.type === 'text' ? elevator.cabinEffect.copLogo.value : null}
                  </div>}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="mt-4 pt-4 border-t text-right text-sm text-gray-500">
                  <p>{isProposal ? (language === 'zh' ? '方案日期' : language === 'zh-en' ? 'Proposal Date / 方案日期' : 'Proposal Date') : t.quotationDate}: {quotationDate}</p>
                </div>

                {(showPartList || showFunctionList) && (
                  <div className="break-before-page">
                    {hasDumbwaiter && <DumbwaiterConfiguration parts={showPartList} functions={showFunctionList} />}
                    {showPartList && hasOtherLift && (
                      <div className="mt-6 pt-4 border-t">
                        <h3 className="text-lg font-semibold mb-3">{t.partListTitle}</h3>
                        {partListGroups.map((group) => (
                        <div key={group.key} className="mb-5">
                          {(partListTemplate === 'both' || group.isPlatform) && <h4 className="mb-2 font-semibold">{platformText(group.title, language)}</h4>}
                        <table className="w-full text-sm border-collapse printable-table">
                          <thead className="bg-gray-200">
                            {group.isPlatform ? (
                              <tr>
                                <th className="p-2 border border-gray-400 text-left">No.</th>
                                <th className="p-2 border border-gray-400 text-left">{platformText('Category 类别', language)}</th>
                                <th className="p-2 border border-gray-400 text-left">{platformText('Component 名称', language)}</th>
                                <th className="p-2 border border-gray-400 text-left">{platformText('Brand 品牌', language)}</th>
                              </tr>
                            ) : (
                              <tr>
                                <th className="p-2 border border-gray-400 text-left">{t.partListColPart}</th>
                                <th className="p-2 border border-gray-400 text-left">{t.partListColBrand}</th>
                                <th className="p-2 border border-gray-400 text-left">{t.partListColOrigin}</th>
                              </tr>
                            )}
                          </thead>
                          <tbody>
                            {group.rows.map(row =>
                              row.type === 'section' ? (
                                <tr key={row.id} className="bg-gray-100">
                                  <td colSpan={group.isPlatform ? 4 : 3} className="p-2 border border-gray-400 font-semibold">{row.label}</td>
                                </tr>
                              ) : group.isPlatform ? (
                                <tr key={row.id}>
                                  <td className="p-2 border border-gray-400">{row.no}</td>
                                  <td className="p-2 border border-gray-400">{platformText(row.category || '', language)}</td>
                                  <td className="p-2 border border-gray-400">{platformText(row.label, language)}</td>
                                  <td className="p-2 border border-gray-400">{row.brand}</td>
                                </tr>
                              ) : (
                                <tr key={row.id}>
                                  <td className="p-2 border border-gray-400">{row.label}</td>
                                  <td className="p-2 border border-gray-400">{row.brand}</td>
                                  <td className="p-2 border border-gray-400">{row.origin}</td>
                                </tr>
                              )
                            )}
                          </tbody>
                        </table>
                        </div>
                        ))}
                        <p className="mt-3 text-xs text-gray-500 italic leading-relaxed">{t.partListNote}</p>
                      </div>
                    )}

                    {showFunctionList && hasStandardLift && (
                      <div className="mt-6 pt-4 border-t break-before-page">
                        <h3 className="text-lg font-semibold mb-3">{t.standardFeaturesTitle}</h3>
                        <table className="w-full text-sm border-collapse printable-table">
                          <tbody>
                            {standardFeatures.flatMap((group) =>
                              group.rows.map((featureRow, rowIndex) => (
                                <tr key={`${group.category}-${rowIndex}`}>
                                  {rowIndex === 0 && (
                                    <td
                                      rowSpan={group.rows.length}
                                      className="w-[23%] p-2 border border-gray-400 align-middle"
                                    >
                                      {translateStandardFeature(group.category, language)}
                                    </td>
                                  )}
                                  <td className="w-[38.5%] p-2 border border-gray-400">{translateStandardFeature(cargoAdjustedFeatureText(featureRow[0], hasCargoElevator), language)}</td>
                                  <td className="w-[38.5%] p-2 border border-gray-400">{translateStandardFeature(cargoAdjustedFeatureText(featureRow[1], hasCargoElevator), language)}</td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    )}
                    {showFunctionList && hasPlatformLift && (
                      <div className="mt-6 pt-4 border-t break-before-page">
                        <h3 className="text-lg font-semibold mb-3">{platformText('Platform Lift Functions 平台梯功能表', language)}</h3>
                        <table className="w-full text-sm border-collapse printable-table print:[&_td]:py-1 print:[&_th]:py-1">
                          <colgroup><col className="w-[7%]" /><col className="w-[65%]" /><col className="w-[28%]" /></colgroup>
                          <thead className="bg-gray-200"><tr>
                            {['No. 序号', 'Function 功能', 'Remarks 备注'].map(label => <th key={label} className="p-2 border border-gray-400 text-left">{platformText(label, language)}</th>)}
                          </tr></thead>
                          <tbody>{platformFeatures.map(feature => <tr key={feature.no}>
                            <td className="p-2 border border-gray-400">{feature.no}</td>
                            <td className="p-2 border border-gray-400">{platformText(feature.name, language)}</td>
                            <td className="p-2 border border-gray-400">{platformText(feature.remark || '', language)}</td>
                          </tr>)}</tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {showCompanyShowcase && (
                  <CompanyShowcase ref={companyShowcaseRef} language={language} />
                )}
              </div>
              <div className="hidden print:block print-footer">
                www.xinfuji.com
              </div>
            </div>
          </div>
        </div>

        {/* 历史报价 */}
        {isClient && (
          <div id="quote-history" className="mt-6 scroll-mt-36 no-print">
            <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="text-lg font-semibold text-gray-700">
                历史报价
                <span className="ml-2 text-sm font-normal text-gray-400">
                  {historySearch.trim() ? `${filteredQuoteHistory.length} / ${quoteHistory.length}` : quoteHistory.length} 份
                </span>
              </h2>
              <div className="flex w-full items-center gap-2 sm:w-auto">
                <label className="relative min-w-0 flex-1 sm:w-80 sm:flex-none">
                  <span className="sr-only">搜索历史报价</span>
                  <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                  <input
                    type="search"
                    value={historySearch}
                    onChange={(event) => setHistorySearch(event.target.value)}
                    placeholder="搜索客户名称、单号、项目、国家或型号"
                    className="h-9 w-full rounded-md border border-gray-300 bg-white pl-9 pr-9 text-sm text-gray-700 shadow-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  />
                  {historySearch && (
                    <button
                      type="button"
                      onClick={() => setHistorySearch('')}
                      aria-label="清除搜索"
                      title="清除搜索"
                      className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                    >
                      <X size={15} />
                    </button>
                  )}
                </label>
                {quoteHistory.length > 0 && (
                  <button
                    onClick={async () => {
                      if (!window.confirm('清空全部历史？')) return;
                      try { await quoteStorage.removeItem(HISTORY_KEY); setQuoteHistory([]); }
                      catch { window.alert('清空失败，原报价仍然保留。'); }
                    }}
                    className="shrink-0 text-xs text-red-400 hover:text-red-600"
                  >
                    清空
                  </button>
                )}
              </div>
            </div>

            {quoteHistory.length === 0 ? (
              <div className="bg-white rounded-lg p-6 text-center text-gray-400 text-sm border border-dashed border-gray-200">
                还没有保存的报价。填好报价后点击「Save to Library」即可保存。
              </div>
            ) : filteredQuoteHistory.length === 0 ? (
              <div className="rounded-lg border border-dashed border-gray-200 bg-white p-6 text-center text-sm text-gray-400">
                没有找到匹配的历史报价。
                <button type="button" onClick={() => setHistorySearch('')} className="ml-2 text-blue-600 hover:text-blue-700">
                  清除搜索
                </button>
              </div>
            ) : (
              <div className="bg-white rounded-lg border border-gray-200 divide-y divide-gray-100 overflow-x-auto">
                {filteredQuoteHistory.map(entry => {
                  const date = new Date(entry.savedAt).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
                  const total = entry.grandTotal
                    ? '$' + Math.round(entry.grandTotal).toLocaleString()
                    : '—';
                  // Elevator types: from saved field or fall back to state
                  const types: string[] = entry.elevatorTypes?.length
                    ? entry.elevatorTypes
                    : (entry.state?.elevators ?? []).map((e: any) => e.type).filter(Boolean);
                  const typeLabel = types.length
                    ? types.join(' / ')
                    : '—';
                  const customerName = entry.companyName || entry.customer || entry.buyerName || entry.clientName
                    || entry.state?.companyName || entry.state?.customer || entry.state?.buyerName || entry.state?.clientName || '—';
                  return (
                    <div key={entry.id} className="flex min-w-[1120px] items-center gap-3 px-4 py-2.5 hover:bg-blue-50 transition-colors group">
                      {/* Sequence — oldest saved quote starts from 001 */}
                      <span className="shrink-0 text-xs font-bold text-gray-500 w-10 text-center tabular-nums">
                        {historySequenceById.get(String(entry.id)) || '---'}
                      </span>
                      {/* Badge */}
                      <span className="shrink-0 text-xs font-bold text-blue-600 w-10 text-center leading-tight">
                        {entry.quotationType}
                      </span>
                      {/* Date */}
                      <span className="shrink-0 text-xs text-gray-400 w-20">{entry.quotationDate}</span>
                      {/* No + Project */}
                      <div className="w-32 shrink-0">
                        <div className="text-sm font-bold text-gray-800 truncate">{entry.quotationNo}</div>
                        <div className="text-xs text-gray-400 truncate">{entry.projectName}</div>
                      </div>
                      {/* Elevator type — placed right after No so there's no big gap */}
                      <div className="w-24 shrink-0 text-xs text-gray-700" title={elevatorCategories(entry).join(' / ')}>
                        <div className="text-[11px] text-gray-400">梯种</div>
                        <div className="break-words">{elevatorCategories(entry).join(' / ')}</div>
                      </div>
                      <div className="w-48 shrink-0 text-xs text-gray-600 truncate font-mono" title={typeLabel}>
                        {typeLabel}
                        {entry.elevatorCount > 1 && <span className="ml-1 text-gray-400">×{entry.elevatorCount}</span>}
                      </div>
                      {/* Company — flex-1 fills the remaining space */}
                      <div className="flex-1 min-w-0 text-xs text-gray-400 truncate">{customerName}</div>
                      {/* Total */}
                      <span className="shrink-0 text-sm font-semibold text-gray-700 w-20 text-right">{total}</span>
                      {/* Saved time */}
                      <span className="shrink-0 text-xs text-gray-400 w-20 text-right">{date}</span>
                      {/* Actions */}
                      <div className="shrink-0 flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => void useAsTemplate(entry)}
                          title="用作模板：保留配置，清空公司和项目，生成新报价"
                          className="inline-flex items-center gap-1 text-xs text-gray-700 px-2 py-1 rounded border border-gray-300 hover:bg-gray-100"
                        ><CopyPlus size={14} />用作模板</button>
                        <button
                          onClick={() => loadFromHistory(entry)}
                          className="text-xs bg-blue-500 text-white rounded px-3 py-1 hover:bg-blue-600 transition-colors"
                        >载入</button>
                        <button
                          onClick={() => deleteFromHistory(entry.id)}
                          className="text-xs text-red-400 hover:text-red-600 px-2 py-1 rounded border border-red-200 hover:border-red-400 transition-colors"
                        >删除</button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {pendingExport && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 no-print" role="dialog" aria-modal="true" aria-labelledby="export-preflight-title">
            <div className="w-full max-w-2xl overflow-hidden rounded-lg bg-white shadow-2xl">
              <div className="border-b border-gray-200 px-6 py-4">
                <h2 id="export-preflight-title" className="text-lg font-bold text-gray-900">导出前检查</h2>
                <p className="mt-1 text-sm text-gray-600">发现以下内容可能影响报价完整性，请确认后再导出。</p>
              </div>
              <div className="max-h-[60vh] overflow-y-auto px-6 py-4">
                <ul className="divide-y divide-gray-100">
                  {preflightIssues.map((issue, index) => (
                    <li key={`${issue.category}-${index}`} className="flex gap-4 py-3">
                      <span className="w-20 shrink-0 text-sm font-semibold text-amber-700">{issue.category}</span>
                      <span className="text-sm leading-6 text-gray-800">{issue.message}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="flex flex-col-reverse gap-2 border-t border-gray-200 bg-gray-50 px-6 py-4 sm:flex-row sm:justify-end">
                <button type="button" onClick={continueExport} className="px-4 py-2 text-sm font-semibold text-gray-700 hover:text-gray-950">
                  仍然导出
                </button>
                <button type="button" onClick={closePreflight} className="rounded-md bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                  返回修改
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

export default Quote;
