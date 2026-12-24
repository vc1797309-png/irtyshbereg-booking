import { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CalendarDays, ChevronLeft, ChevronRight, CircleCheck, Clock3, Compass, Home, Plus, RotateCcw, Trees, Users, Wallet, X, LogOut, LockKeyhole, ArrowUpRight, Printer, MapPin, Search, Building2, FileText } from 'lucide-react';
import { Route, Switch, Router as WouterRouter } from 'wouter';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import vkBridge from '@vkontakte/vk-bridge';
import {
  getGetAdminBookingsQueryKey, getGetAdminSessionQueryKey, getGetAppConfigQueryKey, getGetPropertiesQueryKey,
  getGetPublicBookingStatusQueryKey, getListAvailabilityQueryKey, useCreateAdminSession, useCreateBooking,
  useCreatePhoneBooking, useDeleteAdminSession, useGetAdminBookings,
  useGetAdminSession, useGetAppConfig, useGetProperties, useGetPublicBookingStatus, useListAvailability, useLookupCompanyByInn,
  useUpdateBooking,
} from '@workspace/api-client-react';
import type { AdminLoginInput, Booking as ApiBooking, BookingUpdate, CompanyLookupResult, CreateBookingInput, Property, RuntimeConfig, PublicBookingStatus } from '@workspace/api-client-react';

type Role = 'guest' | 'admin' | 'owner';
type Status = 'Ожидает предоплату' | 'Оплачено' | 'Гость заехал' | 'Уборка' | 'Отменено';
type Unit = { id: string; name: string; kind: 'day' | 'hour'; capacity: number; weekday: number; weekend: number; image: string; descriptor: string; sessionDurationMinutes?: number; cleaningBufferMinutes?: number };
type Booking = {
  id: string; number: string; unitId: string; kind: 'day' | 'hour'; start: string; end: string; slot?: string;
  guests: number; name: string; phone: string; email: string; telegramUsername?: string; status: Status; total: number; prepayment: number;
  payerType?: 'individual' | 'business'; companyInn?: string; companyName?: string; companyKpp?: string; companyOgrn?: string; companyAddress?: string; companyDataDemo?: boolean;
  deposit: 'received' | 'returned' | 'not-received'; addons: string[]; source: 'guest' | 'phone' | 'demo'; createdAt: string;
};

const STORAGE_KEY = 'irtyshbereg-bookings-v1';
const units: Unit[] = [
  { id: 'aframe', name: 'A-Frame Сосновый бор', kind: 'day', capacity: 4, weekday: 6800, weekend: 8200, image: 'aframe.jpg', descriptor: 'Тишина среди сосен · терраса' },
  { id: 'log', name: 'Сруб у Иртыша', kind: 'day', capacity: 6, weekday: 9200, weekend: 10800, image: 'log-cabin.jpg', descriptor: 'Тёплый сруб · вид на реку' },
  { id: 'cedar', name: 'Кедровая баня с чаном', kind: 'hour', capacity: 6, weekday: 3200, weekend: 3900, image: 'bath.jpg', descriptor: 'Кедровый пар · горячий чан' },
  { id: 'panorama', name: 'Панорамная баня Люкс', kind: 'hour', capacity: 8, weekday: 4600, weekend: 5400, image: 'panorama-bath.jpg', descriptor: 'Большие окна · лес и берег' },
];
const defaultUnits = units;
const propertyFeatures: Record<string, string[]> = {
  aframe: ['Панорамные окна', 'Терраса у сосен', 'Мангальная зона', 'До 4 гостей'],
  log: ['Вид на Иртыш', 'Мангальная зона', 'До 6 гостей'],
  cedar: ['Кедровая парная', 'Чан на дровах', 'Купель с пихтой', 'До 6 гостей'],
  panorama: ['Панорамные окна', 'Чан на дровах', 'До 8 гостей'],
};
const addOns = [
  { id: 'tub', name: 'Банный чан', price: 3500 },
  { id: 'broom', name: 'Дубовый веник', price: 450 },
  { id: 'coal', name: 'Угли и розжиг', price: 600 },
];
const statuses: Status[] = ['Ожидает предоплату', 'Оплачено', 'Гость заехал', 'Уборка', 'Отменено'];
const slotStarts = ['09:00', '12:00', '15:00', '18:00'];
const rub = (v: number) => new Intl.NumberFormat('ru-RU').format(v) + ' ₽';
const durationLabel = (minutes: number) => minutes % 60 === 0 ? `${minutes / 60} ч.` : `${minutes} мин.`;
const slotEnd = (slot: string, duration: number) => {
  const [hour, minute] = slot.split(':').map(Number);
  const end = (hour * 60 + minute + duration) % (24 * 60);
  return `${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`;
};
const localISO = (date: Date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const shiftDate = (iso: string, amount: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + amount); return localISO(d); };
const prettyDate = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
const dayPrice = (unit: Unit, date: string) => {
  const day = new Date(`${date}T12:00:00`).getDay();
  return day === 0 || day === 6 ? unit.weekend : unit.weekday;
};
const uid = () => `IB-${new Date().getFullYear()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
const statusUrl = (id: string, code: string) => {
  const url = new URL(window.location.href);
  url.pathname = import.meta.env.BASE_URL || '/';
  url.search = '';
  url.hash = '';
  url.searchParams.set('verify', id);
  url.searchParams.set('code', code);
  return url.toString();
};
const printDocument = (target: 'voucher' | 'invoice') => {
  document.body.dataset.printTarget = target;
  window.addEventListener('afterprint', () => { delete document.body.dataset.printTarget; }, { once: true });
  window.print();
};

function makeDemoBookings(): Booking[] {
  const today = localISO(new Date());
  const offsets = [-1, 0, 1, 2, 3, 5, 7];
  const rows: Omit<Booking, 'id' | 'number' | 'createdAt'>[] = [
    { unitId: 'aframe', kind: 'day', start: shiftDate(today, offsets[0]), end: shiftDate(today, offsets[0] + 2), guests: 2, name: 'Анна Крылова', phone: '+7 913 642-18-07', email: 'anna.k@example.ru', status: 'Гость заехал', total: 13600, prepayment: 4080, deposit: 'received', addons: [], source: 'demo' },
    { unitId: 'log', kind: 'day', start: shiftDate(today, offsets[1]), end: shiftDate(today, offsets[1] + 2), guests: 4, name: 'Илья Миронов', phone: '+7 904 581-31-26', email: 'i.mironov@example.ru', status: 'Оплачено', total: 18400, prepayment: 5520, deposit: 'received', addons: [], source: 'demo' },
    { unitId: 'cedar', kind: 'hour', start: shiftDate(today, offsets[1]), end: shiftDate(today, offsets[1]), slot: '15:00', guests: 4, name: 'Мария Белова', phone: '+7 913 702-44-15', email: 'm.belova@example.ru', status: 'Оплачено', total: 7400, prepayment: 2220, deposit: 'received', addons: ['tub', 'broom'], source: 'demo' },
    { unitId: 'panorama', kind: 'hour', start: shiftDate(today, offsets[2]), end: shiftDate(today, offsets[2]), slot: '12:00', guests: 6, name: 'Сергей Новиков', phone: '+7 950 337-60-19', email: 's.novikov@example.ru', status: 'Ожидает предоплату', total: 6000, prepayment: 1800, deposit: 'not-received', addons: ['coal'], source: 'demo' },
    { unitId: 'aframe', kind: 'day', start: shiftDate(today, offsets[3]), end: shiftDate(today, offsets[3] + 2), guests: 3, name: 'Ольга Фомина', phone: '+7 913 915-12-48', email: 'o.fomina@example.ru', status: 'Оплачено', total: 14000, prepayment: 4200, deposit: 'received', addons: [], source: 'demo' },
    { unitId: 'cedar', kind: 'hour', start: shiftDate(today, offsets[5]), end: shiftDate(today, offsets[5]), slot: '18:00', guests: 2, name: 'Денис Петров', phone: '+7 908 824-70-33', email: 'd.petrov@example.ru', status: 'Уборка', total: 3900, prepayment: 1170, deposit: 'not-received', addons: [], source: 'demo' },
    { unitId: 'log', kind: 'day', start: shiftDate(today, offsets[6]), end: shiftDate(today, offsets[6] + 1), guests: 5, name: 'Екатерина Лебедева', phone: '+7 913 333-59-02', email: 'e.leb@example.ru', status: 'Ожидает предоплату', total: 10800, prepayment: 3240, deposit: 'not-received', addons: [], source: 'demo' },
  ];
  return rows.map((r, i) => ({ ...r, id: `demo-${i + 1}`, number: `IB-DEMO-${String(i + 1).padStart(3, '0')}`, createdAt: new Date().toISOString() }));
}
function loadBookings(): Booking[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((booking: Booking & { deposit: boolean | Booking['deposit'] }) => ({
        ...booking,
        deposit: typeof booking.deposit === 'boolean' ? (booking.deposit ? 'received' : 'not-received') : booking.deposit ?? 'not-received',
        addons: booking.addons ?? [],
        source: booking.source ?? 'guest',
      }));
    }
  } catch { /* recover with local demo records */ }
  const seeded = makeDemoBookings(); localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded)); return seeded;
}
function useBookings() {
  const [bookings, setBookings] = useState<Booking[]>(loadBookings);
  useEffect(() => {
    const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_KEY) setBookings(event.newValue ? JSON.parse(event.newValue) : []); };
    window.addEventListener('storage', onStorage); return () => window.removeEventListener('storage', onStorage);
  }, []);
  const commit = (next: Booking[]) => { setBookings(next); localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); };
  return { bookings, commit };
}

function BookingStatusPage({ config, id, code }: { config: RuntimeConfig; id: string; code: string }) {
  const params = { id, code };
  const query = useGetPublicBookingStatus(params, {
    query: { enabled: config.persistence === 'database', queryKey: getGetPublicBookingStatusQueryKey(params), retry: false },
  });
  const [localBooking] = useState<Booking | undefined>(() => config.persistence === 'local'
    ? loadBookings().find(item => item.id === id && item.number === code)
    : undefined);
  const booking = config.persistence === 'local' ? localBooking : query.data;
  const isLoading = config.persistence === 'database' && query.isLoading;
  const queryError = query.error as { status?: number; response?: { status?: number } } | null;
  const missingBooking = !booking && (config.persistence === 'local' || queryError?.status === 404 || queryError?.response?.status === 404);
  const isError = config.persistence === 'database' && query.isError && !missingBooking;
  const status = booking && ('bookingNumber' in booking ? statusFromApi(booking.status) : booking.status);
  const property = booking && ('propertyName' in booking ? booking.propertyName : units.find(item => item.id === booking.unitId)?.name);
  const dateText = booking && ('bookingNumber' in booking
    ? `${prettyDate(booking.startDate)}${booking.kind === 'day' && booking.endDate ? ` — ${prettyDate(booking.endDate)}` : booking.slot ? ` · ${booking.slot}` : ''}`
    : `${prettyDate(booking.start)}${booking.kind === 'day' ? ` — ${prettyDate(booking.end)}` : ` · ${booking.slot}`}`);
  return <main className="status-page">
    <div className="status-card">
      <a className="status-brand" href="/" data-testid="link-status-home"><Trees size={22}/> ИртышБерег</a>
      {isLoading ? <div className="status-loading" data-testid="status-public-loading"><div className="skeleton-line"/><div className="skeleton-line short"/><p>Проверяем состояние бронирования…</p></div>
        : isError || missingBooking ? <div className="status-empty" role="status" data-testid="status-public-not-found"><span className="status-seal"><X size={22}/></span><span className="eyebrow">ПРОВЕРКА БРОНИ</span><h1>{isError ? 'Не удалось проверить бронь' : 'Бронь не найдена'}</h1><p>{isError ? 'Сервис статуса временно недоступен. Попробуйте ещё раз чуть позже.' : 'Проверьте ссылку или номер ваучера. Сведения о гостях на этой странице не показываются.'}</p>{isError && <button className="button button-outline" onClick={() => query.refetch()} data-testid="button-retry-public-status">Повторить проверку</button>}<a className="button button-primary" href="/" data-testid="link-status-home-back">Вернуться на витрину</a></div>
        : booking ? <div className="status-result" data-testid="status-public-booking"><span className="status-seal"><CircleCheck size={22}/></span><span className="eyebrow">ПРОВЕРКА БРОНИ</span><h1>Бронирование найдено</h1><p className="status-booking-number">{'bookingNumber' in booking ? booking.bookingNumber : booking.number}</p><span className={`status-pill status-${status === 'Оплачено' ? 'paid' : status === 'Отменено' ? 'cancelled' : 'pending'}`}>{status}</span><div className="status-details"><div><span>ОБЪЕКТ</span><strong>{property}</strong></div><div><span>ДАТЫ / СЕАНС</span><strong>{dateText}</strong></div><div><span>ГОСТИ</span><strong>{'bookingNumber' in booking ? booking.guestCount : booking.guests}</strong></div><div><span>ИТОГО</span><strong>{rub('bookingNumber' in booking ? booking.totalRub : booking.total)}</strong></div><div><span>ПРЕДОПЛАТА 30%</span><strong>{rub('bookingNumber' in booking ? booking.prepaymentRub : booking.prepayment)}</strong></div></div><p className="status-privacy">Публичная проверка показывает только состояние брони и не раскрывает контакты гостя.</p></div> : null}
    </div>
  </main>;
}
function isConflict(bookings: Booking[], unitId: string, start: string, end: string, slot?: string, exclude?: string) {
  const requestedUnit = units.find(u => u.id === unitId);
  return bookings.some(b => {
    if (b.id === exclude || b.unitId !== unitId) return false;
    if (requestedUnit?.kind === 'day') return start < b.end && b.start < end;
    if (!slot || !b.slot || b.start !== start) return false;
    const t = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
    return t(slot) < t(b.slot) + 180 && t(b.slot) < t(slot) + 180;
  });
}

const propertyPresentation: Record<string, Pick<Unit, 'image' | 'descriptor'>> = {
  aframe: { image: 'aframe.jpg', descriptor: 'Тишина среди сосен · терраса' },
  log: { image: 'log-cabin.jpg', descriptor: 'Тёплый сруб · вид на реку' },
  cedar: { image: 'bath.jpg', descriptor: 'Кедровый пар · горячий чан' },
  panorama: { image: 'panorama-bath.jpg', descriptor: 'Большие окна · лес и берег' },
};
const mapProperty = (property: Property): Unit => ({
  id: property.id, name: property.name, kind: property.kind, capacity: property.capacity,
  weekday: property.weekdayRateRub, weekend: property.weekendRateRub,
  sessionDurationMinutes: property.sessionDurationMinutes, cleaningBufferMinutes: property.cleaningBufferMinutes,
  ...(propertyPresentation[property.id] ?? { image: 'aframe.jpg', descriptor: 'Отдых у Иртыша' }),
});
const statusFromApi = (status: ApiBooking['status']): Status => ({
  pending_payment: 'Ожидает предоплату', paid: 'Оплачено', checked_in: 'Гость заехал',
  cleaning: 'Уборка', cancelled: 'Отменено',
} as Record<ApiBooking['status'], Status>)[status];
const statusToApi = (status: Status): BookingUpdate['status'] => ({
  'Ожидает предоплату': 'pending_payment', 'Оплачено': 'paid',
  'Гость заехал': 'checked_in', 'Уборка': 'cleaning', 'Отменено': 'cancelled',
}[status] as BookingUpdate['status']);
const depositFromApi = (deposit: ApiBooking['deposit']): Booking['deposit'] => ({
  not_received: 'not-received', received: 'received', returned: 'returned',
} as Record<ApiBooking['deposit'], Booking['deposit']>)[deposit];
const depositToApi = (deposit: Booking['deposit']): BookingUpdate['deposit'] => ({
  'not-received': 'not_received', received: 'received', returned: 'returned',
}[deposit] as BookingUpdate['deposit']);
const bookingFromApi = (booking: ApiBooking): Booking => ({
  id: booking.id, number: booking.bookingNumber, unitId: booking.propertyId, kind: booking.kind,
  start: booking.startDate, end: booking.endDate ?? booking.startDate, slot: booking.slot ?? undefined,
  guests: booking.guestCount, name: booking.guestName, phone: booking.guestPhone,
  email: booking.guestEmail ?? '', status: statusFromApi(booking.status),
  telegramUsername: booking.telegramUsername ?? undefined,
  payerType: booking.payerType, companyInn: booking.companyInn ?? undefined,
  companyName: booking.companyName ?? undefined, companyKpp: booking.companyKpp ?? undefined,
  companyOgrn: booking.companyOgrn ?? undefined, companyAddress: booking.companyAddress ?? undefined,
  companyDataDemo: booking.companyDataDemo,
  total: booking.totalRub, prepayment: booking.prepaymentRub, deposit: depositFromApi(booking.deposit),
  addons: booking.addonIds, source: booking.source, createdAt: booking.createdAt,
});
const bookingInput = (unit: Unit, input: { start: string; end: string; slot?: string; guests: string | number; name: string; phone: string; email?: string; telegramUsername?: string; addons?: string[]; payerType?: 'individual' | 'business'; companyInn?: string; companyName?: string; companyKpp?: string | null; companyOgrn?: string; companyAddress?: string; companyDataDemo?: boolean }): CreateBookingInput => ({
  propertyId: unit.id, kind: unit.kind, startDate: input.start,
  endDate: unit.kind === 'day' ? input.end : null, startTime: unit.kind === 'hour' ? input.slot ?? null : null,
  guestCount: Number(input.guests), guestName: input.name.trim(), guestPhone: input.phone.trim(),
  guestEmail: input.email?.trim() || null, telegramUsername: input.telegramUsername?.trim().replace(/^@/, '') || null,
  payerType: input.payerType ?? 'individual', companyInn: input.companyInn ?? null, companyName: input.companyName ?? null,
  companyKpp: input.companyKpp ?? null, companyOgrn: input.companyOgrn ?? null, companyAddress: input.companyAddress ?? null,
  companyDataDemo: input.companyDataDemo ?? false, addonIds: input.addons ?? [],
});
const getErrorMessage = (error: unknown, fallback: string) => {
  const candidate = error as { message?: string; status?: number; response?: { status?: number } };
  const status = candidate?.status ?? candidate?.response?.status;
  if (status === 409) return 'Это время уже занято. Обновите даты или выберите другой объект/слот.';
  return candidate?.message || fallback;
};

function App() {
  useEffect(() => {
    const vkAppId = new URLSearchParams(window.location.search).get('vk_app_id');
    if (vkAppId) void vkBridge.send('VKWebAppInit').catch(() => undefined);
  }, []);
  const configQuery = useGetAppConfig({ query: { queryKey: getGetAppConfigQueryKey() } });
  if (configQuery.isLoading) return <div className="system-state" data-testid="status-config-loading"><div className="skeleton-line"/><p>Подключаем берег…</p></div>;
  if (configQuery.isError || !configQuery.data) return <div className="system-state error" role="alert" data-testid="status-config-error"><h1>Не удалось загрузить настройки</h1><p>Режим хранения не определён. Демо-данные не будут открыты.</p><button className="button button-outline" onClick={() => configQuery.refetch()}>Повторить</button></div>;
  const verifyId = new URLSearchParams(window.location.search).get('verify');
  const verifyCode = new URLSearchParams(window.location.search).get('code');
  if (verifyId && verifyCode) return <BookingStatusPage config={configQuery.data} id={verifyId} code={verifyCode}/>;
  return configQuery.data.persistence === 'local' ? <LocalApp config={configQuery.data}/> : <DatabaseApp config={configQuery.data}/>;
}

function LocalApp({ config }: { config: RuntimeConfig }) {
  const { bookings, commit } = useBookings();
  const [role, setRole] = useState<Role>('guest');
  const [toast, setToast] = useState('');
  const [selected, setSelected] = useState<Booking | null>(null);
  const [roleHint, setRoleHint] = useState('');
  const flash = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 3600); };
  const addBooking = (data: Booking) => { commit([data, ...bookings]); };
  return <main className="app-shell">
    <header className="topbar">
      <a className="brand" href="/" onClick={(e) => e.preventDefault()} aria-label="ИртышБерег — главная" data-testid="link-brand-home">
        <span className="brand-mark"><Trees size={22} strokeWidth={1.8}/></span>
        <span><strong>ИртышБерег</strong><small>БРОНИРОВАНИЕ И CRM</small></span>
      </a>
      <div className="top-location"><span className="location-dot"/><span>Чернолучье · Омская область</span></div>
      <div className="role-switch" role="tablist" aria-label="Выбор роли">
        {([{ id: 'guest', label: 'Витрина гостя' }, { id: 'admin', label: 'Шахматка админа' }, { id: 'owner', label: 'Кабинет владельца' }] as const).map(item =>
          <button type="button" key={item.id} onClick={() => { setRole(item.id); setRoleHint(item.id === 'guest' ? 'Каталог домиков и бань, свободные даты и мгновенный ваучер.' : item.id === 'admin' ? 'Календарь занятости, карточки гостей и телефонные брони.' : 'Выручка, загрузка объектов и продажи допуслуг.'); }} className={role === item.id ? 'role-active' : ''} role="tab" aria-selected={role === item.id} data-testid={`role-${item.id}`}>{item.label}</button>)}
      </div>
    </header>
    {roleHint && <div className="role-hint" role="status" data-testid="status-role-hint">{roleHint}</div>}
    {role === 'guest' && <GuestView bookings={bookings} addBooking={addBooking} flash={flash}/>}
    {role === 'admin' && <AdminView bookings={bookings} commit={commit} selected={selected} setSelected={setSelected} flash={flash}/>}
    {role === 'owner' && <OwnerView bookings={bookings}/>}
    {toast && <div className="toast" role="status" data-testid="status-toast"><CircleCheck size={17}/>{toast}</div>}
    <footer className="footer"><span>ИртышБерег <span className="footer-dot">·</span> локальный демонстрационный режим</span><span>Данные хранятся в этом браузере · {config.persistence}</span></footer>
  </main>;
}

function DatabaseApp({ config }: { config: RuntimeConfig }) {
  const queryClient = useQueryClient();
  const [role, setRole] = useState<Role>('guest');
  const [toast, setToast] = useState('');
  const [selected, setSelected] = useState<Booking | null>(null);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [roleHint, setRoleHint] = useState('');
  const flash = (message: string) => { setToast(message); window.setTimeout(() => setToast(''), 3600); };
  const propsQuery = useGetProperties({ query: { queryKey: getGetPropertiesQueryKey() } });
  const sessionQuery = useGetAdminSession({
    query: { enabled: role !== 'guest' && config.adminLoginEnabled, queryKey: getGetAdminSessionQueryKey(), retry: false },
  });
  const authenticated = Boolean(sessionQuery.data?.authenticated);
  const bookingsQuery = useGetAdminBookings({
    query: {
      enabled: role !== 'guest' && config.adminLoginEnabled && authenticated && !sessionQuery.isFetching && propsQuery.isSuccess,
      queryKey: getGetAdminBookingsQueryKey(), refetchInterval: 15000, retry: false,
    },
  });
  const login = useCreateAdminSession();
  const logout = useDeleteAdminSession();
  const createGuest = useCreateBooking();
  const createPhone = useCreatePhoneBooking();
  const update = useUpdateBooking();
  const properties = (propsQuery.data ?? []).map(mapProperty);
  const bookings = (bookingsQuery.data ?? []).map(bookingFromApi);

  useEffect(() => {
    if (role !== 'guest' && !config.adminLoginEnabled) setSelected(null);
  }, [role, config.adminLoginEnabled]);
  const invalidateBookings = () => {
    queryClient.invalidateQueries({ queryKey: getGetAdminBookingsQueryKey() });
    queryClient.invalidateQueries({ queryKey: getListAvailabilityQueryKey() });
  };
  const submitLogin = (event: React.FormEvent) => {
    event.preventDefault();
    setLoginError('');
    login.mutate({ data: { password } as AdminLoginInput }, {
      onSuccess: (session) => {
        setPassword('');
        if (session.authenticated) {
          queryClient.setQueryData(getGetAdminSessionQueryKey(), session);
          queryClient.invalidateQueries({ queryKey: getGetAdminBookingsQueryKey() });
        } else setLoginError('Пароль не принят. Проверьте данные и попробуйте ещё раз.');
      },
      onError: error => setLoginError(getErrorMessage(error, 'Не удалось войти. Повторите попытку.')),
    });
  };
  const signOut = () => logout.mutate(undefined, {
    onSuccess: () => {
      queryClient.setQueryData(getGetAdminSessionQueryKey(), { authenticated: false, configured: true });
      queryClient.removeQueries({ queryKey: getGetAdminBookingsQueryKey() });
      setSelected(null); setRole('guest'); flash('Вы вышли из рабочего пространства.');
    },
    onError: error => flash(getErrorMessage(error, 'Не удалось завершить сеанс.')),
  });
  const renderProtected = () => {
    if (!config.adminLoginEnabled) return <section className="dashboard-main"><div className="modal-backdrop access-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setRole('guest'); }}><div className="access-card access-dialog" role="dialog" aria-modal="true" aria-labelledby="setup-title" data-testid="status-admin-setup"><button type="button" className="icon-close" onClick={() => setRole('guest')} aria-label="Закрыть вход" data-testid="button-close-login"><X/></button><LockKeyhole/><span className="eyebrow">ТРЕБУЕТСЯ НАСТРОЙКА</span><h1 id="setup-title">Вход ещё не настроен</h1><p>Администраторский вход пока не включён на сервере. Календарь и бронирования останутся закрытыми, пока владелец не настроит доступ.</p><button className="button button-outline" onClick={() => setRole('guest')} data-testid="button-login-back">Вернуться на витрину</button></div></div></section>;
    if (sessionQuery.isLoading || sessionQuery.isFetching) return <section className="dashboard-main"><div className="access-card"><div className="skeleton-line"/><p>Проверяем защищённый сеанс…</p></div></section>;
    if (sessionQuery.isError) return <section className="dashboard-main"><div className="access-card error" role="alert"><h1>Не удалось проверить сеанс</h1><p>Рабочие данные закрыты, пока сервер не подтвердит доступ.</p><button className="button button-outline" onClick={() => sessionQuery.refetch()}>Повторить</button></div></section>;
    if (!authenticated) return <section className="dashboard-main"><div className="modal-backdrop access-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setRole('guest'); }}><form className="access-card login-card access-dialog" role="dialog" aria-modal="true" aria-labelledby="login-title" onSubmit={submitLogin} data-testid="form-admin-login"><button type="button" className="icon-close" onClick={() => setRole('guest')} aria-label="Закрыть вход" data-testid="button-close-login"><X/></button><LockKeyhole/><span className="eyebrow">ЗАКРЫТЫЙ РАЗДЕЛ</span><h1 id="login-title">{role === 'admin' ? 'Вход для команды' : 'Кабинет владельца'}</h1><p>Введите пароль администратора. Сеанс подтверждает сервер; до успешного входа брони не загружаются.</p><label className="field"><span>Пароль</span><input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} data-testid="input-admin-password"/></label>{loginError && <div className="form-error" role="alert" data-testid="status-login-error">{loginError}</div>}<button className="button button-primary" type="submit" disabled={login.isPending || !password} data-testid="button-admin-login">{login.isPending ? 'Проверяем…' : 'Войти'}</button></form></div></section>;
    if (propsQuery.isLoading) return <section className="dashboard-main"><div className="access-card"><div className="skeleton-line"/><p>Загружаем объекты…</p></div></section>;
    if (propsQuery.isError) return <section className="dashboard-main"><div className="access-card error" role="alert"><h1>Не удалось загрузить объекты</h1><p>Календарь недоступен, пока серверный список объектов не загружен.</p><button className="button button-outline" onClick={() => propsQuery.refetch()}>Повторить</button></div></section>;
    if (properties.length === 0) return <section className="dashboard-main"><div className="access-card error" role="alert"><h1>Объекты не настроены</h1><p>Сервер вернул пустой каталог. Календарь и телефонная бронь недоступны.</p></div></section>;
    if (bookingsQuery.isLoading) return <section className="dashboard-main"><div className="access-card"><div className="skeleton-line"/><p>Загружаем бронирования…</p></div></section>;
    if (bookingsQuery.isError) return <section className="dashboard-main"><div className="access-card error" role="alert"><h1>Не удалось загрузить бронирования</h1><p>Серверные данные не заменяются локальными демонстрационными записями.</p><button className="button button-outline" onClick={() => bookingsQuery.refetch()}>Повторить</button></div></section>;
    return role === 'admin'
      ? <AdminView bookings={bookings} commit={() => undefined} selected={selected} setSelected={setSelected} flash={flash} properties={properties} mode="database" busy={createPhone.isPending || update.isPending} onPhoneBooking={input => new Promise((resolve, reject) => createPhone.mutate({ data: input }, { onSuccess: value => { invalidateBookings(); resolve(bookingFromApi(value)); }, onError: reject }))} onUpdateBooking={(id, patch) => new Promise((resolve, reject) => update.mutate({ id, data: patch }, { onSuccess: value => { invalidateBookings(); resolve(bookingFromApi(value)); }, onError: reject }))} onSignOut={signOut}/>
      : <><div className="owner-toolbar"><button className="button button-quiet" onClick={signOut} data-testid="button-admin-signout"><LogOut size={15}/>Выйти</button></div><OwnerView bookings={bookings} properties={properties} mode="database"/></>;
  };
  return <main className="app-shell">
    <header className="topbar">
      <a className="brand" href="/" onClick={e => e.preventDefault()} aria-label="ИртышБерег — главная" data-testid="link-brand-home"><span className="brand-mark"><Trees size={22} strokeWidth={1.8}/></span><span><strong>ИртышБерег</strong><small>БРОНИРОВАНИЕ И CRM</small></span></a>
      <div className="top-location"><span className="location-dot"/><span>Чернолучье · Омская область</span></div>
      <div className="role-switch" role="tablist" aria-label="Раздел приложения">
        {[{ id: 'guest' as const, label: 'Витрина гостя' }, { id: 'admin' as const, label: 'Шахматка админа' }, { id: 'owner' as const, label: 'Кабинет владельца' }].map(item => <button type="button" key={item.id} onClick={() => { setRole(item.id); setSelected(null); setLoginError(''); setRoleHint(item.id === 'guest' ? 'Каталог домиков и бань, свободные даты и мгновенный ваучер.' : item.id === 'admin' ? 'Для команды: шахматка, карточки гостей и телефонные брони.' : 'Для владельца: выручка, загрузка и услуги. Вход защищён.'); }} className={role === item.id ? 'role-active' : ''} role="tab" aria-selected={role === item.id} data-testid={`role-${item.id}`}>{item.label}</button>)}
      </div>
    </header>
    {roleHint && <div className="role-hint" role="status" data-testid="status-role-hint">{roleHint}</div>}
    {role === 'guest' ? propsQuery.isLoading ? <div className="system-state" data-testid="status-properties-loading"><div className="skeleton-line"/><p>Загружаем объекты для бронирования…</p></div> : propsQuery.isError ? <div className="system-state error" role="alert" data-testid="status-properties-error"><h1>Не удалось загрузить объекты</h1><p>Серверное хранилище временно недоступно. Локальные демо-данные не используются.</p><button className="button button-outline" onClick={() => propsQuery.refetch()}>Повторить</button></div> : properties.length === 0 ? <div className="system-state error" role="alert" data-testid="status-properties-empty"><h1>Каталог пока пуст</h1><p>Сервер не настроил объекты для бронирования.</p></div> : <GuestView bookings={[]} addBooking={b => new Promise((resolve, reject) => createGuest.mutate({ data: bookingInput(properties.find(u => u.id === b.unitId) ?? properties[0], b) }, { onSuccess: value => { invalidateBookings(); resolve(bookingFromApi(value)); }, onError: reject }))} flash={flash} properties={properties} database submitting={createGuest.isPending}/> : renderProtected()}
    {toast && <div className="toast" role="status" data-testid="status-toast"><CircleCheck size={17}/>{toast}</div>}
    <footer className="footer"><span>ИртышБерег <span className="footer-dot">·</span> подключённая база</span><span>Рабочие записи управляются сервером</span></footer>
  </main>;
}

function GuestView({ bookings, addBooking, flash, properties, database = false, submitting = false }: {
  bookings: Booking[]; addBooking: (b: Booking) => void | Booking | Promise<Booking>; flash: (s: string) => void;
  properties?: Unit[]; database?: boolean; submitting?: boolean;
}) {
  const [kind, setKind] = useState<'day' | 'hour'>('day');
  const [unitId, setUnitId] = useState('aframe');
  const [arrival, setArrival] = useState(localISO(new Date()));
  const [departure, setDeparture] = useState(shiftDate(localISO(new Date()), 1));
  const [slot, setSlot] = useState('12:00');
  const [guests, setGuests] = useState('2');
  const [addonsChosen, setAddonsChosen] = useState<string[]>([]);
  const [guest, setGuest] = useState({ name: '', phone: '', email: '', telegramUsername: '' });
  const [payerType, setPayerType] = useState<'individual' | 'business'>('individual');
  const [companyInn, setCompanyInn] = useState('');
  const [companyDetails, setCompanyDetails] = useState<CompanyLookupResult | null>(null);
  const companyLookup = useLookupCompanyByInn();
  const [voucher, setVoucher] = useState<Booking | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const webApp = (window as Window & { Telegram?: { WebApp?: { ready?: () => void; initDataUnsafe?: { user?: { first_name?: string; last_name?: string; username?: string } } } } }).Telegram?.WebApp;
    try { webApp?.ready?.(); } catch { /* Telegram host may expose a partial bridge */ }
    const user = webApp?.initDataUnsafe?.user;
    if (!user) return;
    const suggestedName = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
    setGuest(value => ({
      ...value,
      name: value.name || suggestedName,
      telegramUsername: value.telegramUsername || (user.username ? `@${user.username}` : ''),
    }));
  }, []);
  const unitList = properties ?? defaultUnits;
  const visibleUnits = unitList.filter(u => u.kind === kind);
  const current = unitList.find(u => u.id === unitId) ?? visibleUnits[0] ?? unitList[0];
  const availabilityParams = { fromDate: arrival, toDate: kind === 'day' && departure > arrival ? departure : shiftDate(arrival, 1) };
  const availabilityQuery = useListAvailability(availabilityParams, {
    query: { enabled: database && Boolean(current), queryKey: getListAvailabilityQueryKey(availabilityParams) },
  });
  const nights = Math.max(1, Math.round((new Date(`${departure}T12:00:00`).getTime() - new Date(`${arrival}T12:00:00`).getTime()) / 86400000));
  const base = current.kind === 'day' ? Array.from({ length: nights }, (_, i) => dayPrice(current, shiftDate(arrival, i))).reduce((a, b) => a + b, 0) : dayPrice(current, arrival) * 2;
  const extrasTotal = addonsChosen.reduce((sum, id) => sum + (addOns.find(x => x.id === id)?.price ?? 0), 0);
  const total = base + extrasTotal, prepayment = Math.round(total * .3);
  const conflictsAt = (start: string, end: string, selectedSlot?: string) => {
    if (!database) return isConflict(bookings, current.id, start, end, selectedSlot);
    if (availabilityQuery.isError) return true;
    const from = selectedSlot ? new Date(`${start}T${selectedSlot}:00+03:00`).getTime() : new Date(`${start}T15:00:00+03:00`).getTime();
    const minutes = current.sessionDurationMinutes ?? 120;
    const buffer = current.cleaningBufferMinutes ?? 60;
    const to = selectedSlot
      ? from + (minutes + buffer) * 60000
      : new Date(`${end}T12:00:00+03:00`).getTime() + buffer * 60000;
    return (availabilityQuery.data ?? []).some(interval => interval.propertyId === current.id &&
      new Date(interval.startAt).getTime() < to && from < new Date(interval.endAt).getTime());
  };
  const availableSlots = slotStarts.filter(s => !conflictsAt(arrival, arrival, s));
  const effectiveSlot = availableSlots.includes(slot) ? slot : availableSlots[0] ?? '';
  const selectedConflict = conflictsAt(arrival, current.kind === 'day' ? departure : arrival, current.kind === 'hour' ? effectiveSlot : undefined);
  const chooseKind = (next: 'day' | 'hour') => { setKind(next); setUnitId(unitList.find(u => u.kind === next)?.id ?? ''); setError(''); };
  const findCompany = async () => {
    const normalizedInn = companyInn.replace(/\D/g, '');
    if (!/^\d{10}(\d{2})?$/.test(normalizedInn)) {
      setError('Введите ИНН организации из 10 цифр или ИП из 12 цифр.');
      return;
    }
    try {
      const result = await companyLookup.mutateAsync({ data: { inn: normalizedInn } });
      setCompanyInn(result.inn);
      setCompanyDetails(result);
      setError('');
    } catch (lookupError) {
      setCompanyDetails(null);
      setError(getErrorMessage(lookupError, 'Не удалось найти реквизиты. Проверьте ИНН и повторите поиск.'));
    }
  };
  const updateCompanyField = (field: 'name' | 'kpp' | 'ogrn' | 'address', value: string) => {
    setCompanyDetails(current => current ? { ...current, [field]: value } : current);
  };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!current) return;
    const count = Number(guests);
    if (!arrival || (kind === 'day' && (!departure || departure <= arrival))) { setError('Проверьте даты: выезд должен быть позже заезда.'); return; }
    if (kind === 'day' && arrival < localISO(new Date())) { setError('Дата заезда не может быть в прошлом.'); return; }
    if (kind === 'hour' && arrival < localISO(new Date())) { setError('Выберите сегодняшнюю или будущую дату.'); return; }
    if (!Number.isInteger(count) || count < 1 || count > current.capacity) { setError(`Для этого объекта можно указать от 1 до ${current.capacity} гостей.`); return; }
     if (database && availabilityQuery.isLoading) { setError('Проверяем свободные даты. Подождите немного.'); return; }
     if (selectedConflict) { setError(database ? 'Это время уже недоступно. Обновите даты или выберите другой слот.' : 'Это время уже занято с учётом часа на уборку. Выберите другой слот или объект.'); return; }
    if (guest.name.trim().length < 2 || !/^\+?[\d\s()-]{10,}$/.test(guest.phone) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guest.email) || (guest.telegramUsername && !/^@?[A-Za-z0-9_]{5,32}$/.test(guest.telegramUsername))) { setError('Укажите имя, корректный телефон и электронную почту. Проверьте Telegram username.'); return; }
     if (payerType === 'business' && (!companyDetails || companyDetails.inn !== companyInn.replace(/\D/g, '') || !companyDetails.name.trim() || !companyDetails.ogrn.trim() || !companyDetails.address.trim())) { setError('Найдите и проверьте реквизиты организации перед оформлением брони.'); return; }
     const booking: Booking = { id: uid(), number: uid(), unitId: current.id, kind, start: arrival, end: kind === 'day' ? departure : arrival, slot: kind === 'hour' ? effectiveSlot : undefined, guests: count, name: guest.name.trim(), phone: guest.phone.trim(), email: guest.email.trim(), telegramUsername: guest.telegramUsername.trim().replace(/^@/, '') || undefined, payerType, companyInn: companyDetails?.inn, companyName: companyDetails?.name, companyKpp: companyDetails?.kpp ?? undefined, companyOgrn: companyDetails?.ogrn, companyAddress: companyDetails?.address, companyDataDemo: companyDetails?.demo ?? false, status: 'Ожидает предоплату', total, prepayment, deposit: 'not-received', addons: addonsChosen, source: 'guest', createdAt: new Date().toISOString() };
     try {
       const created = addBooking(booking);
       if (created && typeof (created as Promise<Booking>).then === 'function') setVoucher(await created as Booking);
       else setVoucher((created as Booking | undefined) ?? booking);
       setError('');
       if (!database) flash('Бронирование сохранено. Ваучер готов.');
     } catch (submitError) { setError(getErrorMessage(submitError, 'Не удалось сохранить бронирование.')); }
  };
  const reset = () => { setVoucher(null); setGuest({ name: '', phone: '', email: '', telegramUsername: '' }); setPayerType('individual'); setCompanyInn(''); setCompanyDetails(null); setAddonsChosen([]); setError(''); };
  if (voucher) return <section className="guest-main voucher-wrap">
    <div className="voucher-card" data-testid="voucher-card" id="printable-voucher"><div className="voucher-head"><div><span className="eyebrow">ВАШ ВАУЧЕР</span><h1>До встречи<br/>на берегу.</h1><p>Бронирование принято. Сохраните номер и покажите ваучер при заселении.</p></div><div className="qr-holder"><QRCodeSVG value={statusUrl(voucher.id, voucher.number)} size={126} level="M" includeMargin data-testid="voucher-qr"/><span>СТАТУС ИНФОРМАЦИЯ</span></div></div>
       <div className="voucher-number"><span>НОМЕР БРОНИ</span><strong data-testid="text-booking-number">{voucher.number}</strong><span className="status-pill status-pending">{voucher.status}</span></div>
        <div className="voucher-grid"><div><span>ОБЪЕКТ</span><strong>{unitList.find(u => u.id === voucher.unitId)?.name}</strong></div><div><span>ДАТЫ</span><strong>{prettyDate(voucher.start)}{voucher.kind === 'day' ? ` — ${prettyDate(voucher.end)}` : ` · ${voucher.slot}`}</strong></div><div><span>ГОСТИ</span><strong>{voucher.guests} человека</strong></div><div><span>К ОПЛАТЕ</span><strong>{rub(voucher.total)} <small>· предоплата 30% {rub(voucher.prepayment)}</small></strong></div><div><span>ДОПУСЛУГИ</span><strong>{voucher.addons.length ? voucher.addons.map(id => addOns.find(a => a.id === id)?.name).join(', ') : 'Не выбраны'}</strong></div>{voucher.telegramUsername && <div><span>TELEGRAM</span><strong>@{voucher.telegramUsername.replace(/^@/, '')}</strong></div>}{voucher.payerType === 'business' && <div><span>ПЛАТЕЛЬЩИК</span><strong>{voucher.companyName}<small>ИНН {voucher.companyInn}</small></strong></div>}</div>
      <div className="voucher-notes"><div><Compass size={20}/><div><strong>Как добраться</strong><p>Направление — посёлок Чернолучье, Омская область. Точный маршрут и точку въезда подтвердит администратор перед визитом.</p><div className="route-schematic" aria-label="Схема маршрута из Омска в Чернолучье" data-testid="route-schematic"><span>ОМСК</span><i/><span>ЧЕРНОЛУЧЬЕ</span><small>≈ 35 минут на автомобиле</small></div><div className="map-routes"><a className="map-route" href="https://2gis.ru/omsk/search/Чернолучье" target="_blank" rel="noreferrer" data-testid="link-2gis">Открыть в 2ГИС <ArrowUpRight size={13}/></a><a className="map-route" href="https://yandex.ru/maps/?rtext=Омск~Чернолучье%2C+Омская+область&rtt=auto" target="_blank" rel="noreferrer" data-testid="link-yandex">Построить маршрут в Яндекс.Картах <ArrowUpRight size={13}/></a></div></div></div><div><CircleCheck size={20}/><div><strong>Правила заезда</strong><p>Домик: заезд с 15:00, выезд до 12:00. Возьмите документ, удостоверяющий личность. Для бани приезжайте к началу выбранного слота; время уборки заложено между сеансами.</p></div></div></div>
       <div className="voucher-actions"><button className="button button-primary" onClick={() => printDocument('voucher')} data-testid="button-print-voucher"><Printer size={16}/>Скачать / Распечатать PDF-ваучер</button><button className="button button-outline" onClick={reset} data-testid="button-new-booking">Создать ещё бронирование <Plus size={17}/></button></div>
     </div>
     {voucher.payerType === 'business' && <div className="invoice-card" id="printable-invoice" data-testid="invoice-preview">
       <div className="invoice-heading"><div><span className="eyebrow">СЧЁТ НА ОПЛАТУ</span><h2>Счёт № {voucher.number}</h2><p>от {new Date().toLocaleDateString('ru-RU')}</p></div><FileText size={28}/></div>
       {(voucher.companyDataDemo || !voucher.companyInn) && <div className="invoice-demo-warning">Демо-документ. Реквизиты получателя ниже указаны для прототипа и не подходят для реальной оплаты.</div>}
       <div className="invoice-parties"><div><span>ПОЛУЧАТЕЛЬ</span><strong>ООО «ИртышБерег» · демонстрационные реквизиты</strong><p>ИНН 5500000000 · КПП 550001001<br/>ОГРН 1205500000000<br/>Омская область, Чернолучье<br/>Банк: реквизиты не настроены<br/>Р/с, БИК и к/с: заполнить перед использованием</p></div><div><span>ПЛАТЕЛЬЩИК</span><strong>{voucher.companyName}</strong><p>ИНН {voucher.companyInn}{voucher.companyKpp ? ` · КПП ${voucher.companyKpp}` : ''}<br/>ОГРН {voucher.companyOgrn}<br/>{voucher.companyAddress}</p></div></div>
       <div className="invoice-service"><span>Основание</span><strong>Бронирование {voucher.number} · {unitList.find(u => u.id === voucher.unitId)?.name}</strong><span>Период</span><strong>{prettyDate(voucher.start)}{voucher.kind === 'day' ? ` — ${prettyDate(voucher.end)}` : ` · ${voucher.slot}`}</strong><span>Гости</span><strong>{voucher.guests}</strong></div>
       <div className="invoice-amounts"><div><span>Полная стоимость брони</span><strong>{rub(voucher.total)}</strong></div><div><span>Аванс к оплате · 30%</span><strong>{rub(voucher.prepayment)}</strong></div><div className="invoice-payable"><span>Итого к оплате</span><strong>{rub(voucher.prepayment)}</strong></div></div>
       <p className="invoice-footer">Счёт сформирован автоматически в демо-прототипе. Перед реальными расчётами замените реквизиты получателя и проверьте сведения плательщика.</p>
       <div className="voucher-actions"><button className="button button-primary" onClick={() => printDocument('invoice')} data-testid="button-print-invoice"><Printer size={16}/>Сформировать счёт на оплату (PDF)</button></div>
     </div>}
  </section>;
  return <section className="guest-main">
    <div className="hero-strip"><div className="hero-copy"><span className="eyebrow"><span className="eyebrow-line"/>ТИШИНА СИБИРСКОГО БЕРЕГА</span><h1>Сосны. Пар.<br/><em>Большая вода.</em></h1><p>База отдыха и банный комплекс в сосновом бору Чернолучья · 35 минут от центра Омска</p><div className="hero-note"><span className="hero-rule"/><span>Прямой берег Иртыша · Омская область</span></div></div><div className="hero-art"><div className="sun-disc"/><div className="river-line river-a"/><div className="river-line river-b"/><div className="pine pine-one"/><div className="pine pine-two"/><span className="art-caption">ИРТЫШ · ЧЕРНОЛУЧЬЕ</span></div></div>
    <div className="booking-layout"><div className="catalog-column">
      <div className="section-head"><div><span className="eyebrow">ВЫБЕРИТЕ СВОЙ ОТДЫХ</span><h2>Место, где время тише</h2></div><div className="kind-toggle" role="tablist" aria-label="Тип размещения"><button className={kind === 'day' ? 'selected' : ''} onClick={() => chooseKind('day')} role="tab" aria-selected={kind === 'day'} data-testid="tab-day"><Home size={16}/> Домики</button><button className={kind === 'hour' ? 'selected' : ''} onClick={() => chooseKind('hour')} role="tab" aria-selected={kind === 'hour'} data-testid="tab-hour"><Clock3 size={16}/> Бани и чаны</button></div></div>
      <div className="unit-grid">{visibleUnits.map((unit, i) => <button className={`unit-card ${unitId === unit.id ? 'unit-selected' : ''}`} key={unit.id} onClick={() => { setUnitId(unit.id); setError(''); }} data-testid={`card-unit-${unit.id}`} aria-pressed={unitId === unit.id}>
        <div className={`unit-photo photo-${unit.id}`} style={{ backgroundImage: `linear-gradient(180deg, transparent 40%, rgba(22,37,31,.38)), url("${import.meta.env.BASE_URL}images/${unit.image}")` }}><span className="photo-index">0{i + 1} / 0{visibleUnits.length}</span><span className="photo-kind">{unit.kind === 'day' ? 'ПРОЖИВАНИЕ' : 'БАННЫЙ СЕАНС'}</span></div>
        <div className="unit-info"><div className="unit-title-row"><h3>{unit.name}</h3><span className="capacity"><Users size={14}/>{unit.capacity}</span></div><p>{unit.descriptor}</p><div className="property-tags">{(propertyFeatures[unit.id] ?? [`До ${unit.capacity} гостей`]).map((feature, tagIndex) => <span key={feature} data-testid={`tag-unit-${unit.id}-${tagIndex}`}>{feature}</span>)}</div>{i === 0 && <span className="popularity-mark">Часто выбирают</span>}<div className="price-compare"><span>ТАРИФ ЗА {unit.kind === 'day' ? 'НОЧЬ' : 'СЕАНС'}</span><div className="price-line"><span>Будни</span><strong>{rub(unit.weekday)}</strong></div><div className="price-line weekend-price"><span>Выходные</span><strong>{rub(unit.weekend)}</strong></div></div></div>
      </button>)}</div>
    </div>
    <form className="booking-panel" onSubmit={submit} noValidate>
      <div className="panel-title"><span className="eyebrow">БРОНИРОВАНИЕ</span><span className="step-marker">01 <i>/ 02</i></span></div>
      <h2>{current.name}</h2><p className="booking-desc">{kind === 'day' ? 'Выберите даты проживания. Стоимость считается по каждому дню.' : `Сеанс — ${durationLabel(current.sessionDurationMinutes ?? 120)}. После него — ${durationLabel(current.cleaningBufferMinutes ?? 60)} на подготовку.`}</p>
      <div className={`form-grid ${kind === 'hour' ? 'hour-grid' : ''}`}>
        <label className="field"><span>{kind === 'day' ? 'Заезд' : 'Дата'}</span><input aria-label={kind === 'day' ? 'Дата заезда' : 'Дата бани'} type="date" value={arrival} min={localISO(new Date())} onChange={e => { setArrival(e.target.value); setError(''); }} data-testid="input-arrival"/></label>
        {kind === 'day' ? <label className="field"><span>Выезд</span><input aria-label="Дата выезда" type="date" value={departure} min={shiftDate(arrival, 1)} onChange={e => { setDeparture(e.target.value); setError(''); }} data-testid="input-departure"/></label> :
          <label className="field"><span>Начало сеанса</span><select aria-label="Время начала" value={effectiveSlot} onChange={e => setSlot(e.target.value)} data-testid="select-slot">{availableSlots.length ? availableSlots.map(s => <option value={s} key={s}>{s} — {slotEnd(s, current.sessionDurationMinutes ?? 120)}</option>) : <option value="">Нет свободных слотов</option>}</select></label>}
        <label className="field guests-field"><span>Гостей · до {current.capacity}</span><select aria-label="Количество гостей" value={guests} onChange={e => setGuests(e.target.value)} data-testid="select-guests">{Array.from({ length: current.capacity }, (_, i) => <option value={i + 1} key={i + 1}>{i + 1} {i === 0 ? 'гость' : i < 4 ? 'гостя' : 'гостей'}</option>)}</select></label>
      </div>
      {kind === 'hour' && <p className="buffer-note"><Clock3 size={14}/> Между сеансами автоматически предусмотрено {durationLabel(current.cleaningBufferMinutes ?? 60)} на уборку.</p>}
      <div className="addon-block"><div className="addon-label">К отдыху можно добавить <span>ПО ЖЕЛАНИЮ</span></div>{addOns.map(item => <label key={item.id} className="addon-row"><input type="checkbox" checked={addonsChosen.includes(item.id)} onChange={() => setAddonsChosen(old => old.includes(item.id) ? old.filter(x => x !== item.id) : [...old, item.id])} data-testid={`addon-${item.id}`}/><span className="custom-check"/><span>{item.name}</span><strong>+{rub(item.price)}</strong></label>)}</div>
      <div className="total-block"><div><span>{kind === 'day' ? `${nights} ${nights === 1 ? 'ночь' : 'ночи'} · проживание` : 'Банный сеанс · 2 часа'}</span><strong>{rub(base)}</strong></div>{addonsChosen.map(id => <div key={id}><span>{addOns.find(a => a.id === id)?.name}</span><strong>{rub(addOns.find(a => a.id === id)?.price ?? 0)}</strong></div>)}<div className="total-row"><span>Итого</span><strong data-testid="text-total">{rub(total)}</strong></div><div className="prepay-row"><span>Предоплата 30%</span><strong data-testid="text-prepayment">{rub(prepayment)}</strong></div></div>
       <div className="guest-fields">
         <div className="payer-choice" role="group" aria-label="Кто оплачивает бронирование">
           <button type="button" className={payerType === 'individual' ? 'selected' : ''} onClick={() => { setPayerType('individual'); setCompanyDetails(null); setCompanyInn(''); setError(''); }} aria-pressed={payerType === 'individual'} data-testid="button-payer-individual"><Wallet size={15}/> Физлицо · оплата по СБП</button>
           <button type="button" className={payerType === 'business' ? 'selected' : ''} onClick={() => { setPayerType('business'); setError(''); }} aria-pressed={payerType === 'business'} data-testid="button-payer-business"><Building2 size={15}/> Организация / ИП · счёт</button>
         </div>
         {payerType === 'individual' && <p className="payer-prototype-note">В прототипе способ оплаты сохраняется как выбор плательщика; приём платежей по СБП пока не подключён.</p>}
         {payerType === 'business' && <div className="company-lookup" data-testid="company-lookup">
           <label className="field"><span>ИНН организации или ИП</span><div className="inn-input-row"><input inputMode="numeric" maxLength={12} value={companyInn} onChange={e => { setCompanyInn(e.target.value.replace(/\D/g, '').slice(0, 12)); setCompanyDetails(null); setError(''); }} placeholder="10 или 12 цифр" data-testid="input-company-inn"/><button type="button" className="button button-outline" onClick={findCompany} disabled={companyLookup.isPending} data-testid="button-find-company"><Search size={14}/>{companyLookup.isPending ? 'Ищем…' : 'Найти по ИНН'}</button></div></label>
           {companyDetails && <div className="company-details" data-testid="company-details">
             {companyDetails.demo && <p className="company-demo-note">Демо-режим: DaData не подключена. Используются примерные реквизиты; перед оплатой проверьте их.</p>}
             <label className="field"><span>Название</span><input value={companyDetails.name} onChange={e => updateCompanyField('name', e.target.value)} data-testid="input-company-name"/></label>
             <div className="form-grid"><label className="field"><span>КПП</span><input value={companyDetails.kpp ?? ''} onChange={e => updateCompanyField('kpp', e.target.value)} data-testid="input-company-kpp"/></label><label className="field"><span>ОГРН / ОГРНИП</span><input value={companyDetails.ogrn} onChange={e => updateCompanyField('ogrn', e.target.value)} data-testid="input-company-ogrn"/></label></div>
             <label className="field"><span>Юридический адрес</span><input value={companyDetails.address} onChange={e => updateCompanyField('address', e.target.value)} data-testid="input-company-address"/></label>
           </div>}
         </div>}
         <label className="field"><span>{payerType === 'business' ? 'Контактное лицо' : 'Ваше имя'}</span><input value={guest.name} onChange={e => setGuest({ ...guest, name: e.target.value })} placeholder="Как к вам обращаться" autoComplete="name" data-testid="input-guest-name"/></label>
         <div className="form-grid"><label className="field"><span>Телефон</span><input value={guest.phone} onChange={e => setGuest({ ...guest, phone: e.target.value })} placeholder="+7 900 000-00-00" autoComplete="tel" data-testid="input-guest-phone"/></label><label className="field"><span>Электронная почта</span><input type="email" value={guest.email} onChange={e => setGuest({ ...guest, email: e.target.value })} placeholder="name@mail.ru" autoComplete="email" data-testid="input-guest-email"/></label></div>
         <label className="field"><span>Telegram username · необязательно</span><input value={guest.telegramUsername} onChange={e => setGuest({ ...guest, telegramUsername: e.target.value })} placeholder="@username" autoComplete="off" data-testid="input-guest-telegram"/></label>
       </div>
       {database && availabilityQuery.isError && <div className="form-error" role="alert" data-testid="status-availability-error">Не удалось проверить занятость. Бронирование временно недоступно. <button type="button" className="text-button" onClick={() => availabilityQuery.refetch()} data-testid="button-retry-availability">Повторить</button></div>}
       {database && availabilityQuery.isLoading && <p className="buffer-note" role="status" data-testid="status-availability-loading">Проверяем свободные даты…</p>}
       {error && <div className="form-error" role="alert" data-testid="status-booking-error">{error}</div>}
      {selectedConflict && <div className="availability-warning"><span/>Выбранное время уже недоступно</div>}
       <button className="button button-primary book-submit" type="submit" disabled={submitting || selectedConflict || (kind === 'hour' && !availableSlots.length)} data-testid="button-submit-booking">{submitting ? 'Сохраняем…' : 'Забронировать'} <ChevronRight size={17}/></button>
      <p className="secure-note"><span className="secure-mark">✓</span> Бронь сохраняется сразу · предоплату подтвердит администратор</p>
    </form></div>
    <div className="trust-strip"><div><span className="trust-icon"><Wallet size={19}/></span><strong>Прямое бронирование без комиссий агрегаторов</strong><span>Бронируйте напрямую у базы</span></div><div><span className="trust-icon"><Clock3 size={19}/></span><strong>Горячий сибирский чан на дровах</strong><span>Настоящее тепло в любое время года</span></div><div><span className="trust-icon"><CircleCheck size={19}/></span><strong>Моментальный ваучер</strong><span>Подтверждение сразу после брони</span></div></div>
  </section>;
}

function AdminView({ bookings, commit, selected, setSelected, flash, properties, mode = 'local', onPhoneBooking, onUpdateBooking, onSignOut, busy = false }: {
  bookings: Booking[]; commit: (b: Booking[]) => void; selected: Booking | null; setSelected: (b: Booking | null) => void;
  flash: (s: string) => void; properties?: Unit[]; mode?: 'local' | 'database';
  onPhoneBooking?: (input: CreateBookingInput) => Promise<Booking>;
  onUpdateBooking?: (id: string, patch: BookingUpdate) => Promise<Booking>;
  onSignOut?: () => void;
  busy?: boolean;
}) {
  const unitList = properties ?? defaultUnits;
  const units = unitList;
  const [anchor, setAnchor] = useState(localISO(new Date()));
  const [manualOpen, setManualOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const days = Array.from({ length: 10 }, (_, i) => shiftDate(anchor, i));
  const [manual, setManual] = useState({ unitId: 'aframe', start: localISO(new Date()), end: shiftDate(localISO(new Date()), 1), slot: '12:00', name: '', phone: '', guests: '2' });
  const selectDay = (delta: number) => setAnchor(shiftDate(anchor, delta));
  const manualSubmit = async (e: React.FormEvent) => {
    e.preventDefault(); const unit = unitList.find(u => u.id === manual.unitId)!; const guests = Number(manual.guests);
    if (!manual.name.trim() || !/^\+?[\d\s()-]{10,}$/.test(manual.phone) || guests < 1 || guests > unit.capacity) { flash('Заполните имя, телефон и проверьте количество гостей.'); return; }
    if (manual.start < localISO(new Date()) || (unit.kind === 'day' && manual.end <= manual.start)) { flash('Проверьте даты бронирования.'); return; }
     if (mode === 'local' && isConflict(bookings, unit.id, manual.start, unit.kind === 'day' ? manual.end : manual.start, unit.kind === 'hour' ? manual.slot : undefined)) { flash('Объект занят на эти даты или время с учётом уборки.'); return; }
    const amount = unit.kind === 'day' ? Array.from({ length: Math.round((new Date(`${manual.end}T12:00:00`).getTime() - new Date(`${manual.start}T12:00:00`).getTime()) / 86400000) }, (_, i) => dayPrice(unit, shiftDate(manual.start, i))).reduce((a,b) => a+b, 0) : dayPrice(unit, manual.start) * 2;
    const booking: Booking = { id: uid(), number: uid(), unitId: unit.id, kind: unit.kind, start: manual.start, end: unit.kind === 'day' ? manual.end : manual.start, slot: unit.kind === 'hour' ? manual.slot : undefined, guests, name: manual.name.trim(), phone: manual.phone.trim(), email: '', status: 'Ожидает предоплату', total: amount, prepayment: Math.round(amount * .3), deposit: 'not-received', addons: [], source: 'phone', createdAt: new Date().toISOString() };
     try {
       if (mode === 'database' && onPhoneBooking) {
         const created = await onPhoneBooking(bookingInput(unit, { start: manual.start, end: manual.end, slot: manual.slot, guests: manual.guests, name: manual.name, phone: manual.phone }));
         flash(`Телефонная бронь ${created.number} сохранена.`);
       } else { commit([booking, ...bookings]); flash(`Телефонная бронь ${booking.number} сохранена.`); }
       setManualOpen(false); setManual({ ...manual, name: '', phone: '' });
     } catch (error) { flash(getErrorMessage(error, 'Не удалось сохранить телефонную бронь.')); }
  };
  const changeStatus = async (id: string, status: Status) => {
    if (mode === 'database' && onUpdateBooking) {
      try { setSelected(await onUpdateBooking(id, { status: statusToApi(status) })); }
      catch (error) { flash(getErrorMessage(error, 'Не удалось изменить статус.')); }
      return;
    }
    commit(bookings.map(b => b.id === id ? { ...b, status } : b));
    const next = bookings.find(b => b.id === id); if (next) setSelected({ ...next, status });
  };
  const toggleDeposit = async (id: string) => {
    const selectedBooking = bookings.find(b => b.id === id);
    if (!selectedBooking) return;
    const nextDeposit: Booking['deposit'] = selectedBooking.deposit === 'received' ? 'returned' : 'received';
    if (mode === 'database' && onUpdateBooking) {
      try { setSelected(await onUpdateBooking(id, { deposit: depositToApi(nextDeposit) })); }
      catch (error) { flash(getErrorMessage(error, 'Не удалось обновить залог.')); }
      return;
    }
    const next = bookings.map(b => b.id === id ? { ...b, deposit: nextDeposit } : b); commit(next);
    const updated = next.find(b => b.id === id); if (updated) setSelected(updated);
  };
  const resetData = () => { if (confirmReset) { const seeded = makeDemoBookings(); commit(seeded); setConfirmReset(false); flash('Демо-данные восстановлены.'); } else setConfirmReset(true); };
  const bookingAt = (unit: Unit, date: string) => bookings.filter(b => b.unitId === unit.id && b.status !== 'Отменено' && (unit.kind === 'day' ? date >= b.start && date < b.end : b.start === date)).sort((a,b) => a.start.localeCompare(b.start));
  const statusClass = (status: Status) => status === 'Оплачено' ? 'paid' : status === 'Гость заехал' ? 'checkedin' : status === 'Уборка' ? 'cleaning' : status === 'Отменено' ? 'cancelled' : 'pending';
  return <section className="dashboard-main">
     <div className="page-heading"><div><span className="eyebrow"><span className="eyebrow-line"/>ОПЕРАЦИОННЫЙ ЭКРАН</span><h1>Шахматка размещения</h1><p>Занятость объектов и движение гостей в одном месте.</p></div><div className="heading-actions"><button className="button button-outline" onClick={() => setManualOpen(true)} data-testid="button-manual-booking"><Plus size={16}/>Телефонная бронь</button>{mode === 'local' ? <button className="button button-quiet" onClick={resetData} data-testid="button-reset-demo"><RotateCcw size={15}/>Сбросить демо-данные</button> : <button className="button button-quiet" disabled title="Серверные записи нельзя сбросить через демо-инструменты" data-testid="button-reset-demo-disabled"><RotateCcw size={15}/>Сброс демо отключён</button>}{onSignOut && <button className="button button-quiet" onClick={onSignOut} data-testid="button-admin-signout"><LogOut size={15}/>Выйти</button>}</div></div>
    {confirmReset && <div className="confirm-banner" role="alert"><span>Это заменит все текущие записи демонстрационными.</span><div><button onClick={resetData} className="button button-danger" data-testid="button-confirm-reset">Подтвердить сброс</button><button onClick={() => setConfirmReset(false)} className="text-button">Отмена</button></div></div>}
     <div className="admin-stats"><div><span>БРОНЕЙ В БАЗЕ</span><strong data-testid="metric-bookings">{bookings.length}</strong><small>{mode === 'local' ? 'включая демонстрационные' : 'загружено с сервера'}</small></div><div><span>ЗАЕЗДОВ СЕГОДНЯ</span><strong>{bookings.filter(b => b.kind === 'day' && b.start === localISO(new Date())).length}</strong><small>дата заезда</small></div><div><span>ПРЕДОПЛАТЫ ОЖИДАЮТ</span><strong>{bookings.filter(b => b.status === 'Ожидает предоплату').length}</strong><small>требуют подтверждения</small></div><div className="sync-stat"><span className="sync-dot"/>{mode === 'local' ? 'Синхронизация между вкладками включена' : 'Серверная синхронизация · каждые 15 секунд'}</div></div>
    <div className="calendar-toolbar"><div className="calendar-caption"><CalendarDays size={19}/><div><strong>{prettyDate(days[0])} — {prettyDate(days[days.length - 1])}</strong><span>10 дней · сутки для домиков, сеанс + уборка для бань</span></div></div><div className="calendar-actions"><button aria-label="Предыдущие 10 дней" onClick={() => selectDay(-10)} data-testid="button-calendar-prev"><ChevronLeft/></button><button className="today-button" onClick={() => setAnchor(localISO(new Date()))} data-testid="button-calendar-today">Сегодня</button><button aria-label="Следующие 10 дней" onClick={() => selectDay(10)} data-testid="button-calendar-next"><ChevronRight/></button></div></div>
     <div className="calendar-scroller"><div className="calendar-board" style={{ gridTemplateColumns: `170px repeat(${days.length}, minmax(88px, 1fr))` }}><div className="calendar-corner">ОБЪЕКТ</div>{days.map(date => <div className={`calendar-day ${date === localISO(new Date()) ? 'is-today' : ''}`} key={date} data-testid={`calendar-day-${date}`}><span>{new Date(`${date}T12:00:00`).toLocaleDateString('ru-RU', { weekday: 'short' })}</span><strong>{new Date(`${date}T12:00:00`).getDate()}</strong></div>)}{unitList.map(unit => <div className="calendar-row" key={unit.id}><div className="calendar-unit"><span className={`mini-kind ${unit.kind}`}>{unit.kind === 'day' ? 'Д' : 'Б'}</span><div><strong>{unit.name}</strong><small>{unit.kind === 'day' ? 'ПО НОЧАМ' : 'ПО СЕАНСАМ'}</small></div></div>{days.map(date => { const list = bookingAt(unit, date); return <div className={`calendar-cell ${date === localISO(new Date()) ? 'is-today' : ''}`} key={date}>{list.map(b => <button className={`booking-chip ${statusClass(b.status)}`} key={b.id} title={`${b.name} · ${b.status}`} onClick={() => setSelected(b)} data-testid={`calendar-booking-${b.id}`}><strong>{b.kind === 'hour' ? b.slot : b.start === date ? b.name.split(' ')[0] : 'Занято'}</strong><span>{b.kind === 'hour' ? b.name.split(' ')[0] : b.start === date ? `до ${prettyDate(b.end)}` : 'проживание'}</span></button>)}</div>; })}</div>)}</div></div>
    <div className="calendar-legend"><span><i className="legend-dot pending"/>Ожидает предоплату</span><span><i className="legend-dot paid"/>Оплачено</span><span><i className="legend-dot checkedin"/>Гость заехал</span><span><i className="legend-dot cleaning"/>Уборка</span><small>Нажмите на запись для деталей</small></div>
    <div className="booking-list-head"><div><h2>Последние бронирования</h2><span>Обновляется вместе с шахматкой</span></div><span className="mono-count">{bookings.length} ЗАПИСЕЙ</span></div>
    <div className="booking-table">{bookings.slice(0, 9).map(b => <button key={b.id} className="booking-list-row" onClick={() => setSelected(b)} data-testid={`row-booking-${b.id}`}><span className="booking-date">{prettyDate(b.start)}<small>{b.kind === 'day' ? `до ${prettyDate(b.end)}` : b.slot}</small></span><span className="booking-guest"><strong>{b.name}</strong><small>{b.phone}</small></span><span className="booking-object">{units.find(u => u.id === b.unitId)?.name}</span><span className={`status-pill status-${statusClass(b.status)}`}>{b.status}</span><strong className="booking-amount">{rub(b.total)}</strong><ChevronRight size={16}/></button>)}</div>
     {selected && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setSelected(null); }}><div className="detail-modal" role="dialog" aria-modal="true" aria-labelledby="detail-title"><div className="modal-top"><div><span className="eyebrow">КАРТОЧКА БРОНИ · {selected.number}</span><h2 id="detail-title">{selected.name}</h2></div><button className="icon-close" onClick={() => setSelected(null)} aria-label="Закрыть карточку" data-testid="button-close-booking"><X/></button></div><div className="detail-summary"><div><span>ОБЪЕКТ</span><strong>{units.find(u => u.id === selected.unitId)?.name}</strong></div><div><span>ДАТЫ / СЕАНС</span><strong>{prettyDate(selected.start)}{selected.kind === 'day' ? ` — ${prettyDate(selected.end)}` : ` · ${selected.slot}`}</strong></div><div><span>ТЕЛЕФОН</span><strong>{selected.phone}</strong></div>{selected.payerType === 'business' && <><div><span>КОМПАНИЯ / ПЛАТЕЛЬЩИК</span><strong>{selected.companyName}</strong></div><div><span>ИНН · КПП</span><strong>{selected.companyInn}{selected.companyKpp ? ` · ${selected.companyKpp}` : ''}</strong></div><div><span>ОГРН · АДРЕС</span><strong>{selected.companyOgrn} · {selected.companyAddress}</strong></div></>}{selected.telegramUsername && <div><span>TELEGRAM</span><strong>@{selected.telegramUsername.replace(/^@/, '')}</strong></div>}<div><span>ГОСТЕЙ</span><strong>{selected.guests}</strong></div><div><span>СУММА · ПРЕДОПЛАТА</span><strong>{rub(selected.total)} · {rub(selected.prepayment)}</strong></div><div><span>ДОПОЛНЕНИЯ</span><strong>{selected.addons.length ? selected.addons.map(id => addOns.find(a => a.id === id)?.name).join(', ') : 'Нет'}</strong></div></div><label className="field status-select"><span>Статус бронирования</span><select value={selected.status} disabled={busy} onChange={e => changeStatus(selected.id, e.target.value as Status)} data-testid="select-booking-status">{statuses.map(s => <option key={s} value={s}>{s}</option>)}</select></label><button className={`deposit-control ${selected.deposit === 'received' ? 'deposit-on' : ''}`} onClick={() => toggleDeposit(selected.id)} disabled={busy} aria-pressed={selected.deposit === 'received'} data-testid="button-toggle-deposit"><span className="deposit-check">{selected.deposit === 'received' ? '✓' : selected.deposit === 'returned' ? '↺' : ''}</span><span><strong>Возвратный залог 5 000 ₽</strong><small>{selected.deposit === 'received' ? 'Получен · нажмите, чтобы отметить возврат' : selected.deposit === 'returned' ? 'Возвращён · нажмите, чтобы снова отметить полученным' : 'Не получен · отметить получение'}</small></span><span className="deposit-state">{selected.deposit === 'received' ? 'ПОЛУЧЕН' : selected.deposit === 'returned' ? 'ВОЗВРАЩЁН' : 'НЕ ПОЛУЧЕН'}</span></button><div className="modal-footer"><span>Источник: {selected.source === 'demo' ? 'демо-запись' : selected.source === 'phone' ? 'телефон' : 'сайт'}</span><button className="button button-outline" onClick={() => setSelected(null)} data-testid="button-close-booking-done">Готово</button></div></div></div>}
    {manualOpen && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setManualOpen(false); }}><form className="detail-modal manual-modal" onSubmit={manualSubmit}><div className="modal-top"><div><span className="eyebrow">АДМИНИСТРАТОР · ВРУЧНУЮ</span><h2>Телефонная бронь</h2></div><button type="button" className="icon-close" onClick={() => setManualOpen(false)} aria-label="Закрыть форму" data-testid="button-close-manual"><X/></button></div><p className="modal-intro">{mode === 'local' ? 'Запись останется в этом браузере.' : 'Запись сохранится в серверной базе.'}</p><label className="field"><span>Объект</span><select value={manual.unitId} onChange={e => { const unit = units.find(u => u.id === e.target.value)!; setManual({...manual, unitId: e.target.value, guests: '2', end: shiftDate(manual.start, 1)}); }} data-testid="select-manual-unit">{units.map(u => <option value={u.id} key={u.id}>{u.name}</option>)}</select></label><div className="form-grid"><label className="field"><span>Дата</span><input type="date" min={localISO(new Date())} value={manual.start} onChange={e => setManual({...manual, start: e.target.value})} data-testid="input-manual-date"/></label>{units.find(u => u.id === manual.unitId)?.kind === 'day' ? <label className="field"><span>Выезд</span><input type="date" min={shiftDate(manual.start, 1)} value={manual.end} onChange={e => setManual({...manual, end: e.target.value})} data-testid="input-manual-end"/></label> : <label className="field"><span>Начало сеанса</span><select value={manual.slot} onChange={e => setManual({...manual, slot: e.target.value})} data-testid="select-manual-slot">{slotStarts.map(s => <option key={s}>{s}</option>)}</select></label>}</div><div className="form-grid"><label className="field"><span>Имя гостя</span><input value={manual.name} onChange={e => setManual({...manual, name: e.target.value})} data-testid="input-manual-name"/></label><label className="field"><span>Телефон</span><input value={manual.phone} onChange={e => setManual({...manual, phone: e.target.value})} placeholder="+7 900 000-00-00" data-testid="input-manual-phone"/></label></div><label className="field"><span>Количество гостей · до {units.find(u => u.id === manual.unitId)?.capacity}</span><input type="number" min="1" max={units.find(u => u.id === manual.unitId)?.capacity} value={manual.guests} onChange={e => setManual({...manual, guests: e.target.value})} data-testid="input-manual-guests"/></label><button className="button button-primary full-button" type="submit" disabled={busy} data-testid="button-save-manual">{busy ? 'Сохраняем…' : 'Сохранить бронирование'} <ChevronRight size={17}/></button></form></div>}
  </section>;
}

function OwnerView({ bookings, properties, mode = 'local' }: { bookings: Booking[]; properties?: Unit[]; mode?: 'local' | 'database' }) {
  const unitList = properties ?? defaultUnits;
  const units = unitList;
  const [range, setRange] = useState('30');
  const from = shiftDate(localISO(new Date()), -Number(range) + 1), today = localISO(new Date());
  const filtered = bookings.filter(b => b.status !== 'Отменено' && b.start >= from && b.start <= today);
  const revenue = filtered.reduce((sum, b) => sum + b.total, 0);
  const collected = filtered.reduce((sum, b) => sum + (b.status === 'Ожидает предоплату' ? 0 : b.prepayment), 0);
  const nights = filtered.filter(b => b.kind === 'day').reduce((sum, b) => sum + Math.max(1, Math.round((new Date(`${b.end}T12:00:00`).getTime() - new Date(`${b.start}T12:00:00`).getTime()) / 86400000)), 0);
  const capacityNights = units.filter(u => u.kind === 'day').length * Number(range);
  const baths = filtered.filter(b => b.kind === 'hour').length;
  const occupancy = capacityNights ? Math.min(100, nights / capacityNights * 100) : 0;
  const addonSales = addOns.map(item => ({ ...item, qty: filtered.filter(b => b.addons.includes(item.id)).length, amount: filtered.filter(b => b.addons.includes(item.id)).length * item.price }));
  const dayBuckets = Array.from({ length: 7 }, (_, i) => {
    const date = shiftDate(today, -6 + i); const amount = filtered.filter(b => b.start === date).reduce((sum, b) => sum + b.total, 0);
    return { date, amount };
  });
  const maxBar = Math.max(1, ...dayBuckets.map(d => d.amount));
  return <section className="dashboard-main owner-main">
    <div className="page-heading"><div><span className="eyebrow"><span className="eyebrow-line"/>СВОДКА ВЛАДЕЛЬЦА</span><h1>Цифры берега</h1><p>Выручка, загрузка и дополнительные услуги — из сохранённых броней.</p></div><label className="range-control"><span>ПЕРИОД</span><select value={range} onChange={e => setRange(e.target.value)} data-testid="select-analytics-range"><option value="7">7 дней</option><option value="30">30 дней</option><option value="90">90 дней</option></select></label></div>
     <div className="demo-disclaimer"><span className="demo-mark">i</span><span><strong>{mode === 'local' ? 'Демо-расчёт' : 'Операционная сводка'}</strong> — {mode === 'local' ? 'не бухгалтерская отчётность. Учитываются записи из локального хранилища; ожидаемые предоплаты показаны отдельно.' : 'по разрешённым сервером бронированиям. Отменённые записи исключены.'}</span><span>{prettyDate(from)} — {prettyDate(today)}</span></div>
    <div className="owner-metrics"><div className="owner-metric feature-metric"><span>ОБОРОТ ПО БРОНЯМ</span><strong data-testid="metric-revenue">{rub(revenue)}</strong><small>сумма всех броней за период</small><div className="metric-watermark"><Wallet/></div></div><div className="owner-metric"><span>ПРЕДОПЛАТА ПОЛУЧЕНА</span><strong>{rub(collected)}</strong><small>без статуса «ожидает»</small></div><div className="owner-metric"><span>ЗАГРУЗКА ДОМИКОВ</span><strong>{occupancy.toFixed(1)}<i>%</i></strong><small>{nights} из {capacityNights} доступных ночей</small></div><div className="owner-metric"><span>БАННЫХ СЕАНСОВ</span><strong>{baths}</strong><small>в выбранном периоде</small></div></div>
    <div className="analytics-grid"><div className="analytics-panel revenue-panel"><div className="analytics-title"><div><span className="eyebrow">ПОСЛЕДНИЕ 7 ДНЕЙ</span><h2>Брони по дням</h2></div><span className="chart-total">{rub(dayBuckets.reduce((s,d) => s+d.amount, 0))}</span></div><div className="bar-chart" role="img" aria-label="Сумма бронирований по дням">{dayBuckets.map(item => <div className="bar-group" key={item.date} data-testid={`bar-revenue-${item.date}`}><span className="bar-value">{item.amount ? `${Math.round(item.amount / 1000)}к` : '—'}</span><div className="bar-track"><div className="bar-fill" style={{ height: `${item.amount ? Math.max(8, item.amount / maxBar * 100) : 2}%` }}/></div><span className="bar-label">{new Date(`${item.date}T12:00:00`).toLocaleDateString('ru-RU', { weekday: 'short' })}</span></div>)}</div><div className="chart-foot"><span><i className="chart-key"/>Сумма бронирований по дате начала</span><small>Не является кассовым поступлением</small></div></div>
      <div className="analytics-panel addon-panel"><div className="analytics-title"><div><span className="eyebrow">СОПУТСТВУЮЩИЕ УСЛУГИ</span><h2>Добавки к отдыху</h2></div><span className="addon-count">{addonSales.reduce((s,a) => s+a.qty, 0)} шт.</span></div><div className="addon-sales">{addonSales.map(item => <div className="addon-sale" key={item.id}><span className={`addon-symbol ${item.id}`}>{item.id === 'tub' ? 'Ч' : item.id === 'broom' ? 'В' : 'У'}</span><div className="addon-sale-name"><strong>{item.name}</strong><span>{item.qty} {item.qty === 1 ? 'заказ' : 'заказов'}</span></div><span className="addon-bar-wrap"><i style={{ width: `${Math.max(0, item.qty / Math.max(1, ...addonSales.map(a => a.qty)) * 100)}%` }}/></span><strong className="addon-sale-sum">{rub(item.amount)}</strong></div>)}</div><div className="addon-panel-foot">Продажи считаются по отмеченным дополнениям в бронях.</div></div></div>
    <div className="unit-performance"><div className="performance-heading"><div><span className="eyebrow">ПО ОБЪЕКТАМ</span><h2>Работа площадки</h2></div><span>ЗА ПЕРИОД · {filtered.length} БРОНЕЙ</span></div><div className="performance-table"><div className="performance-row performance-head"><span>ОБЪЕКТ</span><span>КАТЕГОРИЯ</span><span>БРОНИ</span><span>ПРОДАЖИ</span><span>ДОЛЯ ОБОРОТА</span></div>{units.map(unit => { const rows = filtered.filter(b => b.unitId === unit.id); const amount = rows.reduce((s,b) => s+b.total, 0); return <div className="performance-row" key={unit.id}><strong>{unit.name}</strong><span>{unit.kind === 'day' ? 'Проживание' : 'Банный сеанс'}</span><span>{rows.length}</span><strong>{rub(amount)}</strong><div className="share-track"><i style={{ width: `${revenue ? amount / revenue * 100 : 0}%` }}/><small>{revenue ? (amount / revenue * 100).toFixed(1) : '0.0'}%</small></div></div>; })}</div></div>
  </section>;
}

function NotFound() { return <div className="not-found"><span className="eyebrow">ИРТЫШБЕРЕГ</span><h1>Такой страницы нет</h1><a href="/">Вернуться к бронированию</a></div>; }
function Router() { return <Switch><Route path="/" component={App}/><Route component={NotFound}/></Switch>; }
const queryClient = new QueryClient();
function Root() {
  return <QueryClientProvider client={queryClient}><WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}><Router/></WouterRouter></QueryClientProvider>;
}
export default Root;
