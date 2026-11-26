import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { elevatorTemplate } from '@/data/elevatorTemplate';
import { priceScheduleForCountry } from '@/utils/priceCalculator';

const isFreight = (description: string) => /freight|cargo|货梯|载货/i.test(description);
const overseasFreight = (description: string, country: string) =>
  isFreight(description) && !priceScheduleForCountry(country).id.startsWith('vietnam');
function freightFinish(e: Elevator, before: boolean, after: boolean) {
  if (before === after) return e;
  const powder = 'Powder-coated Steel';
  const finish = (value: string, standard: string) => value === (before ? powder : standard) ? (after ? powder : standard) : value;
  return { ...e, carWall: Object.fromEntries(Object.entries(elevatorTemplate.carWall).map(([k,v]) => [k, finish(e.carWall?.[k] ?? v, v)])),
    firstFloorDoor: finish(e.firstFloorDoor, elevatorTemplate.firstFloorDoor), otherFloorsDoor: finish(e.otherFloorsDoor, elevatorTemplate.otherFloorsDoor) };
}
import { defaultPartList, partListTemplates, PartListRow, PartListTemplate, syncPartLists } from '@/data/partListDefaults';
import { Lang } from '@/data/translations';
import { optionalItemOwner } from '@/utils/optionalItemOwner';
import { draftStorage } from '@/utils/localImageLibrary';

const LEGACY_BUTTON_TEXT = 'Round standard';
const DEFAULT_BUTTON_TEXT = 'Round buttons with Braille';
const DEFAULT_CAR_WALL_TEXT = 'Hairline Stainless Steel 304 1.2mm';
const buildDefaultWarrantyText = (months: number | string = 12) =>
  `${months || 12} months from the date the goods depart from the port of shipment.`;
const todayDate = () => new Date().toLocaleDateString('en-CA');
const DEFAULT_FREIGHT_DESTINATION = 'SHANGHAI PORT';
const DEFAULT_EXCHANGE_RATE_BASIS = 6.65;
const DEFAULT_EXCHANGE_RATE_BASIS_SOURCE = '苏州农商行美元汇买价 - 0.05';
const LEGACY_CAR_WALL_TEXTS = new Set([
  'Hairline Stainless Steel',
  'Hairline Stainless Steel 304 1',
]);

const normalizeCabinEffect = (cabinEffect: any) => {
  const nextCabinEffect = JSON.parse(JSON.stringify(cabinEffect ?? elevatorTemplate.cabinEffect));
  nextCabinEffect.cabinImage2 = nextCabinEffect.cabinImage2 ?? '';
  nextCabinEffect.cabinImage3 = nextCabinEffect.cabinImage3 ?? '';
  if (nextCabinEffect.button?.type === 'text' && nextCabinEffect.button.value === LEGACY_BUTTON_TEXT) {
    nextCabinEffect.button.value = DEFAULT_BUTTON_TEXT;
  }
  return nextCabinEffect;
};

const normalizeElevator = (elevator: any) => ({
  ...elevator,
  baseFloorJamb: elevator?.baseFloorJamb ?? elevatorTemplate.baseFloorJamb,
  otherFloorsJamb: elevator?.otherFloorsJamb ?? elevatorTemplate.otherFloorsJamb,
  showNoneHandrailInQuote: elevator?.showNoneHandrailInQuote ?? true,
  showThreeCabinsInProposal: elevator?.showThreeCabinsInProposal ?? false,
  proposalCabinCount: Math.min(3, Math.max(1, Number(elevator?.proposalCabinCount) || (elevator?.showThreeCabinsInProposal ? 3 : 1))),
  cabinEffect: normalizeCabinEffect(elevator?.cabinEffect),
  carWall: {
    ...(elevator?.carWall ?? elevatorTemplate.carWall),
    left: LEGACY_CAR_WALL_TEXTS.has(elevator?.carWall?.left)
      ? DEFAULT_CAR_WALL_TEXT
      : (elevator?.carWall?.left ?? elevatorTemplate.carWall.left),
    right: LEGACY_CAR_WALL_TEXTS.has(elevator?.carWall?.right)
      ? DEFAULT_CAR_WALL_TEXT
      : (elevator?.carWall?.right ?? elevatorTemplate.carWall.right),
    rear: LEGACY_CAR_WALL_TEXTS.has(elevator?.carWall?.rear)
      ? DEFAULT_CAR_WALL_TEXT
      : (elevator?.carWall?.rear ?? elevatorTemplate.carWall.rear),
  },
});

const normalizeOptionalItem = (item: any, fallback: OptionalItem) => ({
  ...fallback,
  ...(item ?? {}),
  qty: item?.qty != null && Number.isFinite(Number(item.qty)) && Number(item.qty) >= 0
    ? Number(item.qty) : fallback.qty,
});

const normalizePartList = (partList: any) =>
  Array.isArray(partList)
    ? partList.map((row) => ({
        ...row,
        ...(row?.id === 's5-3' || /(?:rotate|traction machine) encoder/i.test(String(row?.label ?? ''))
          ? { label: '3、Traction machine encoder', brand: 'HEIDENHAIN', origin: 'Germany' }
          : {}),
        brand:
          row?.id === 's5-3' || /(?:rotate|traction machine) encoder/i.test(String(row?.label ?? ''))
            ? 'HEIDENHAIN'
            : row?.brand === 'Shenling/Ouling'
            ? 'Ouling'
            : row?.brand === 'XINFUJI'
              ? 'FUJI'
              : row?.brand,
      }))
      .map((row) => ({
        ...row,
        brand:
          row?.label === '2、Contactor' && row?.brand === 'FUJI'
            ? 'Fuji Electric'
            : row?.brand,
      }))
    : partList;

const normalizeQuoteState = (state: any) => {
  if (!state || typeof state !== 'object') return state;
  return {
    ...state,
    documentMode: state.documentMode ?? 'quotation',
    showProposalCommercial: state.showProposalCommercial ?? false,
    showCompanyShowcase: state.showCompanyShowcase ?? true,
    fobFreightLabel: typeof state.fobFreightLabel === 'string' ? state.fobFreightLabel : '',
    cifPriceDisplay: state.cifPriceDisplay === 'fob-breakdown' ? 'fob-breakdown' : 'total',
    fobShanghaiLocalCost: Number(state.fobShanghaiLocalCost) || 0,
    cifFreightInsurance: Number(state.cifFreightInsurance) || 0,
    warrantyText: state.warrantyText || buildDefaultWarrantyText(state.warrantyMonths),
    quoteRemarks: state.quoteRemarks ?? '',
    exchangeRateBasis: state.exchangeRateBasis ?? DEFAULT_EXCHANGE_RATE_BASIS,
    exchangeRateBank: state.exchangeRateBank === 'boc' ? 'boc' : 'szrcb',
    exchangeRateBasisMarketRate: state.exchangeRateBasisMarketRate ?? null,
    exchangeRateBasisSource: state.exchangeRateBasisSource ?? DEFAULT_EXCHANGE_RATE_BASIS_SOURCE,
    exchangeRateBasisUpdatedAt: state.exchangeRateBasisUpdatedAt ?? '',
    shaftFrame: normalizeOptionalItem(state.shaftFrame, initialState.shaftFrame),
    temperedGlass: normalizeOptionalItem(state.temperedGlass, initialState.temperedGlass),
    installationFee: normalizeOptionalItem(state.installationFee, initialState.installationFee),
    firstYearMaintenance: normalizeOptionalItem(state.firstYearMaintenance, initialState.firstYearMaintenance),
    elevators: Array.isArray(state.elevators)
      ? state.elevators.map(normalizeElevator)
      : state.elevators,
    partList: normalizePartList(state.partList),
  };
};

// Define types for the state
interface Elevator {
  id: number;
  isCollapsed?: boolean;
  // Add other elevator properties here from elevatorTemplate
  [key: string]: any; // Allow flexible properties
}

interface OptionalItem {
  elevatorId?: number;
  enabled: boolean;
  text: string;
  qty: number;
  price: number;
}

interface QuoteState {
  documentMode: 'quotation' | 'proposal';
  showProposalCommercial: boolean;
  showCompanyShowcase: boolean;
  companyName: string;
  country: string;
  ruc: string;
  quotationNo: string;
  projectName: string;
  quotationType: string;
  cifPriceDisplay: 'total' | 'fob-breakdown';
  fobShanghaiLocalCost: number;
  cifFreightInsurance: number;
  quotationDate: string;
  elevators: Elevator[];
  freightDestination: string;
  fobFreightLabel: string;
  freightCost: number;
  exchangeRate: number;
  targetCurrency: string;
  deliveryDays: number;
  paymentTerm: string;
  warrantyMonths: number;
  warrantyText: string;
  priceValidityDays: number;
  quoteRemarks: string;
  certificationStandard: string;
  showCertificationStandard: boolean;
  exchangeRateBasis: number | string;
  exchangeRateBank: 'szrcb' | 'boc';
  exchangeRateBasisMarketRate: number | null;
  exchangeRateBasisSource: string;
  exchangeRateBasisUpdatedAt: string;
  shaftFrame: OptionalItem;
  temperedGlass: OptionalItem;
  installationFee: OptionalItem;
  firstYearMaintenance: OptionalItem;
  showPartList: boolean;
  showFunctionList: boolean;
  partListTemplate: PartListTemplate;
  partList: PartListRow[];
  language: Lang;
  nextId: number;
  setField: (field: keyof Omit<QuoteState, 'elevators' | 'nextId' | 'setField' | 'addElevator' | 'removeElevator' | 'updateElevator' | 'toggleElevatorCollapse' | 'resetToDefaults' | 'fetchExchangeRate' | 'importState' | 'updatePartListItem' | 'setPartListTemplate'>, value: any) => void;
  addElevator: () => void;
  removeElevator: (id: number) => void;
  moveElevator: (id: number, direction: -1 | 1) => void;
  duplicateElevator: (id: number) => void;
  updateElevator: (id: number, name: string, value: any) => void;
  toggleElevatorCollapse: (id: number) => void;
  updatePartListItem: (id: string, field: 'no' | 'category' | 'label' | 'brand' | 'origin', value: string) => void;
  setPartListTemplate: (template: PartListTemplate) => void;
  resetToDefaults: () => void;
  fetchExchangeRate: () => void;
  importState: (newState: Partial<QuoteState>) => void;
}

const initialState = {
  documentMode: 'quotation' as const,
  showProposalCommercial: false,
  showCompanyShowcase: true,
  companyName: 'Your Company Name',
  country: '',
  ruc: '',
  quotationNo: (() => { const d = new Date(); const yy = String(d.getFullYear()).slice(2); const mm = String(d.getMonth()+1).padStart(2,'0'); const dd = String(d.getDate()).padStart(2,'0'); return `XFJ${yy}${mm}${dd}01`; })(),
  projectName: 'Sample Project',
  quotationType: 'FOB',
  cifPriceDisplay: 'total' as const,
  fobShanghaiLocalCost: 0,
  cifFreightInsurance: 0,
  quotationDate: todayDate(),
  elevators: [{...elevatorTemplate, id: 1}],
  freightDestination: DEFAULT_FREIGHT_DESTINATION,
  fobFreightLabel: '',
  freightCost: 600,
  exchangeRate: 1,
  targetCurrency: 'USD',
  deliveryDays: 35,
  paymentTerm: 'Pay a 30% deposit within 3 days of signing to activate the contract; the 70% balance is due 7 working days before delivery.',
  warrantyMonths: 12,
  warrantyText: buildDefaultWarrantyText(12),
  priceValidityDays: 30,
  quoteRemarks: '',
  certificationStandard: 'CE Certification',
  showCertificationStandard: false,
  exchangeRateBasis: DEFAULT_EXCHANGE_RATE_BASIS,
  exchangeRateBank: 'szrcb' as const,
  exchangeRateBasisMarketRate: null,
  exchangeRateBasisSource: DEFAULT_EXCHANGE_RATE_BASIS_SOURCE,
  exchangeRateBasisUpdatedAt: '',
  shaftFrame: { enabled: false, text: 'Aluminum/Steel shaft frame as Height _____ m', qty: 1, price: 0 },
  temperedGlass: { enabled: false, text: '10mm Tempered Glass ____ m²', qty: 1, price: 0 },
  installationFee: { enabled: false, text: 'Installation Fee', qty: 1, price: 0 },
  firstYearMaintenance: { enabled: false, text: 'First-Year Repair and Maintenance Fee', qty: 1, price: 0 },
  showPartList: true,
  showFunctionList: true,
  partListTemplate: 'standard' as PartListTemplate,
  partList: defaultPartList,
  language: 'en' as Lang,
  nextId: 2,
};

export const useQuoteStore = create<QuoteState>()(
  persist(
    (set, get) => ({
      ...initialState,
      
      // Actions
      setField: (field, value) => set((state) => {
        if (field === 'country') return { country: value, elevators: state.elevators.map(e => freightFinish(e, overseasFreight(e.description, state.country), overseasFreight(e.description, value))) };
        if (field === 'warrantyMonths') {
          const shouldSyncWarrantyText =
            !state.warrantyText || state.warrantyText === buildDefaultWarrantyText(state.warrantyMonths);
          return {
            warrantyMonths: value,
            ...(shouldSyncWarrantyText ? { warrantyText: buildDefaultWarrantyText(value) } : {}),
          };
        }
        return { [field]: value };
      }),

      addElevator: () => set((state) => {
        const last = state.elevators[state.elevators.length - 1];
        const base = last ? { ...last } : { ...elevatorTemplate };
        // Deep-clone nested objects so mutations don't bleed between elevators
        const newElevator = {
          ...base,
          id: state.nextId,
          title: `Elevator #L${state.nextId}`,
          isCollapsed: false,
          cabinEffect: normalizeCabinEffect(last?.cabinEffect ?? elevatorTemplate.cabinEffect),
          carWall: normalizeElevator(last ?? elevatorTemplate).carWall,
          otherFunctions: (last?.otherFunctions ?? elevatorTemplate.otherFunctions).map((f: any) => ({ ...f })),
        };
        return {
          elevators: [...state.elevators, newElevator],
          ...syncPartLists([...state.elevators, newElevator], state.partList),
          nextId: state.nextId + 1,
        };
      }),

      moveElevator: (id, direction) => set((state) => {
        const index = state.elevators.findIndex(elevator => elevator.id === id);
        const target = index + direction;
        if (index < 0 || target < 0 || target >= state.elevators.length) return state;
        const elevators = [...state.elevators];
        [elevators[index], elevators[target]] = [elevators[target], elevators[index]];
        return {
          elevators,
          shaftFrame: { ...state.shaftFrame, elevatorId: optionalItemOwner(state.shaftFrame, state.elevators) },
          temperedGlass: { ...state.temperedGlass, elevatorId: optionalItemOwner(state.temperedGlass, state.elevators) },
          installationFee: { ...state.installationFee, elevatorId: optionalItemOwner(state.installationFee, state.elevators) },
          firstYearMaintenance: { ...state.firstYearMaintenance, elevatorId: optionalItemOwner(state.firstYearMaintenance, state.elevators) },
        };
      }),

      duplicateElevator: (id) => set((state) => {
        const index = state.elevators.findIndex(elevator => elevator.id === id);
        if (index < 0) return state;
        const nextId = Math.max(state.nextId, ...state.elevators.map(elevator => elevator.id + 1));
        const source = state.elevators[index];
        const duplicate = {
          ...structuredClone(source),
          id: nextId,
          title: !source.title || /^Elevator #L\d+$/.test(source.title)
            ? `Elevator #L${nextId}`
            : `${source.title} (Copy)`,
          isCollapsed: true,
        };
        const elevators = [...state.elevators];
        elevators.splice(index + 1, 0, duplicate);
        return { elevators, nextId: nextId + 1, ...syncPartLists(elevators, state.partList) };
      }),

      removeElevator: (id) => set((state) => {
        const elevators = state.elevators.filter(elevator => elevator.id !== id);
        return { elevators, ...syncPartLists(elevators, state.partList) };
      }),

      updateElevator: (id, name, value) => set((state) => {
        const elevators = state.elevators.map(elevator => {
          if (elevator.id !== id) return elevator;
          if (name !== 'description') return { ...elevator, [name]: value };
          return {
            ...freightFinish(elevator, overseasFreight(elevator.description, state.country), overseasFreight(value, state.country)),
            description: value,
            ...(!isFreight(elevator.description) && isFreight(value) ? { speed: '0.5' } : {}),
          };
        });
        return { elevators, ...(name === 'description' ? syncPartLists(elevators, state.partList) : {}) };
      }),

      toggleElevatorCollapse: (id) => set((state) => ({
        elevators: state.elevators.map(elevator =>
          elevator.id === id ? { ...elevator, isCollapsed: !elevator.isCollapsed } : elevator
        ),
      })),

      updatePartListItem: (id, field, value) => set((state) => ({
        partList: state.partList.map(row =>
          row.id === id ? { ...row, [field]: value } : row
        ),
      })),

      setPartListTemplate: (template) => set({
        partListTemplate: template,
        partList: partListTemplates[template].map(row => ({ ...row })),
      }),

      resetToDefaults: () => set({ ...initialState, quotationDate: todayDate() }),

      fetchExchangeRate: async () => {
        const { targetCurrency, exchangeRateBank } = get();
        const currency = targetCurrency && targetCurrency !== '-' ? targetCurrency : 'USD';

        try {
          const response = await fetch(`/api/exchange-rate?currency=${encodeURIComponent(currency)}&bank=${exchangeRateBank}`);
          if (!response.ok) throw new Error(`Exchange rate request failed: ${response.status}`);

          const data = await response.json();
          if (get().exchangeRateBank !== exchangeRateBank || get().targetCurrency !== targetCurrency) return;
          const nextState: Partial<QuoteState> = {
            exchangeRate: currency === 'USD' ? 1 : data.rate,
            exchangeRateBasisSource: data.usdRmbSource || DEFAULT_EXCHANGE_RATE_BASIS_SOURCE,
            exchangeRateBasisMarketRate: Number.isFinite(data.usdRmbMarketRate) ? data.usdRmbMarketRate : null,
            exchangeRateBasisUpdatedAt: data.usdRmbUpdatedAt || '',
          };

          if (Number.isFinite(data.usdRmbBasis) && data.usdRmbBasis > 0) {
            nextState.exchangeRateBasis = data.usdRmbBasis;
          }

          set(nextState);
        } catch (error) {
          console.error('Error fetching exchange rate:', error);
          if (currency === 'USD') set({ exchangeRate: 1 });
        }
      },

      importState: (newState) => set(normalizeQuoteState(newState)),
    }),
    {
      name: 'quote-storage', // name of the item in the storage (must be unique)
      storage: createJSONStorage(() => draftStorage),
      version: 11,
      partialize: (state) => {
        const { quotationDate, ...persistedState } = state;
        return persistedState;
      },
      migrate: (persistedState: any, version) => {
        let nextState = persistedState;
        if (version < 1 && nextState && typeof nextState === 'object') {
          nextState = {
            ...persistedState,
            showCertificationStandard: false,
          };
        }
        if (version < 2) {
          nextState = normalizeQuoteState(nextState);
        }
        if (version < 3) {
          nextState = normalizeQuoteState(nextState);
        }
        if (version < 4) {
          nextState = normalizeQuoteState(nextState);
        }
        if (version < 5) {
          nextState = normalizeQuoteState(nextState);
        }
        if (version < 6 && nextState && typeof nextState === 'object') {
          const { quotationDate, ...rest } = nextState;
          nextState = rest;
        }
        if (version < 7 && nextState && typeof nextState === 'object') {
          nextState = {
            ...nextState,
            freightDestination:
              nextState.freightDestination === 'e.g., Port of Shanghai'
                ? DEFAULT_FREIGHT_DESTINATION
                : nextState.freightDestination,
          };
        }
        if (version < 8) {
          nextState = normalizeQuoteState(nextState);
        }
        if (version < 9) {
          nextState = normalizeQuoteState(nextState);
        }
        if (version < 10) {
          nextState = normalizeQuoteState(nextState);
        }
        if (version < 11) {
          nextState = normalizeQuoteState(nextState);
        }
        return nextState;
      },
    }
  )
);
