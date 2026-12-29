import { Language } from '../types/pos';

type TranslationDict = Record<string, string>;

const en: TranslationDict = {
  centralWaiterStation: 'Central Waiter Station',
  sharedCounterTerminal: 'Shared Counter Terminal',
  managerLogin: 'Manager Login',
  searchStaff: 'Search staff by name or role...',
  availableEmployees: 'Available Employees',
  online: 'Online',
  offline: 'Offline',
  enterPin: 'Enter your individual PIN',
  unlockStartPos: 'Unlock & Start POS',
  clear: 'Clear',
  incorrectPin: 'Incorrect PIN. Please try again.',
  welcomeBack: 'Welcome back',
  busyTables: 'Busy Tables',
  availableTables: 'Available Tables',
  startTakingOrders: 'Start Taking Orders',
  installTabletApp: 'Install Tablet App',
  centralStation: 'Central Station',
  logout: 'Logout',
  tables: 'Tables',
  pos: 'POS Orders',
  cashier: 'Cashier',
  kitchenKds: 'Kitchen KDS',
  baristaKds: 'Barista KDS',
  viewPrint: 'View & Print',
  adminPanel: 'Admin & Reports',
  available: 'Available',
  occupied: 'Occupied',
  reserved: 'Reserved',
  cleaning: 'Cleaning',
  all: 'All',
  indoor: 'Indoor',
  terrace: 'Terrace',
  garden: 'Garden',
  dineIn: 'Dine-in',
  takeaway: 'Takeaway',
  delivery: 'Delivery',
  cartOrders: 'Cart & Orders',
  subtotal: 'Subtotal',
  tax: 'Tax',
  discount: 'Discount',
  total: 'Total',
  sendOrder: 'Send to Kitchen & Bar',
  shiftRequiredWarning: 'Cashier shift is closed. Open a cashier shift before sending orders to Kitchen or Bar.',
  openShift: 'Open Cashier Shift',
  closeShift: 'Close Shift',
  kitchenItemsReady: 'Kitchen Items Ready',
  allOrders: 'All Orders',
  kitchen: 'Kitchen',
  barista: 'Barista',
  bakery: 'Bakery',
  completed: 'Completed',
  pending: 'Pending',
  inProgress: 'In Progress',
  readyForPickup: 'Ready for Pickup',
  reports: 'Reports',
  settings: 'Settings',
  save: 'Save',
  cancel: 'Cancel',
  print: 'Print',
};

const so: TranslationDict = {
  centralWaiterStation: 'Saldhigga Dhexe ee Kabalyeeriga',
  sharedCounterTerminal: 'Miiska Wadaagga ah ee Dalabka',
  managerLogin: 'Galitaanka Maamulaha',
  searchStaff: 'Raadi shaqaalaha magac ama door...',
  availableEmployees: 'Shaqaalaha Diyaarka ah',
  online: 'Khadka ku jira',
  offline: 'Ma maqna',
  enterPin: 'Geli lambarkaaga sirta ah (PIN)',
  unlockStartPos: 'Fur & Bilow POS',
  clear: 'Tirtir',
  incorrectPin: 'PIN khaldan. Fadlan mar kale isku day.',
  welcomeBack: 'Ku soo dhawoow',
  busyTables: 'Miisaska Mashquulka ah',
  availableTables: 'Miisaska Bannaan',
  startTakingOrders: 'Bilow Qaadista Dalabyada',
  installTabletApp: 'Ku Rakib App-ka Tablet-ka',
  centralStation: 'Saldhigga Dhexe',
  logout: 'Ka bax',
  tables: 'Miisaska',
  pos: 'Dalabyada POS',
  cashier: 'Khasnajiga',
  kitchenKds: 'Shaashadda Jikada',
  baristaKds: 'Shaashadda Cabitaanka',
  viewPrint: 'Eeg & Daabac',
  adminPanel: 'Maamulka & Warbixinada',
  available: 'Bannaan',
  occupied: 'La deggan yahay',
  reserved: 'La sii qabsaday',
  cleaning: 'Nadiifin',
  all: 'Dhammaan',
  indoor: 'Gudaha',
  terrace: 'Balakoon',
  garden: 'Beerta',
  dineIn: 'Gudaha Cunid',
  takeaway: 'Qaadasho',
  delivery: 'Gaarsiin',
  cartOrders: 'Gaariga & Dalabyada',
  subtotal: 'Wadar Hoose',
  tax: 'Canshuur',
  discount: 'Dhimis',
  total: 'Wadarta Guud',
  sendOrder: 'U Dir Jikada & Barista',
  shiftRequiredWarning: 'Shiftiga khasnajigu wuu xiran yahay. Fur shifti ka hor intaadan dalab dirin.',
  openShift: 'Fur Shiftiga Khasnajiga',
  closeShift: 'Xir Shiftiga',
  kitchenItemsReady: 'Cuntadu Way Diyaar Tahay',
  allOrders: 'Dhammaan Dalabyada',
  kitchen: 'Jikada',
  barista: 'Barista',
  bakery: 'Foornada',
  completed: 'Dhammaaday',
  pending: 'Sugaya',
  inProgress: 'Shaqo Socota',
  readyForPickup: 'Diyaar u ah Qaadis',
  reports: 'Warbixino',
  settings: 'Dejinta',
  save: 'Kaydi',
  cancel: 'Jooji',
  print: 'Daabac',
};

const ar: TranslationDict = {
  centralWaiterStation: 'محطة النادل المركزية',
  sharedCounterTerminal: 'محطة الكاونتر المشتركة',
  managerLogin: 'دخول المدير',
  searchStaff: 'ابحث عن الموظف بالاسم أو الدور...',
  availableEmployees: 'الموظفون المتاحون',
  online: 'متصل',
  offline: 'غير متصل',
  enterPin: 'أدخل رمز PIN الخاص بك',
  unlockStartPos: 'فتح وبدء نقطة البيع',
  clear: 'مسح',
  incorrectPin: 'رمز PIN غير صحيح. حاول مرة أخرى.',
  welcomeBack: 'أهلاً بك',
  busyTables: 'طاولات مشغولة',
  availableTables: 'طاولات متاحة',
  startTakingOrders: 'بدء استقبال الطلبات',
  installTabletApp: 'تثبيت تطبيق الجهاز اللوحي',
  centralStation: 'المحطة المركزية',
  logout: 'تسجيل الخروج',
  tables: 'الطاولات',
  pos: 'طلبات نقطة البيع',
  cashier: 'أمين الصندوق',
  kitchenKds: 'شاشة المطبخ',
  baristaKds: 'شاشة الباريستا',
  viewPrint: 'عرض وطباعة',
  adminPanel: 'الإدارة والتقارير',
  available: 'متاحة',
  occupied: 'مشغولة',
  reserved: 'محجوزة',
  cleaning: 'تنظيف',
  all: 'الكل',
  indoor: 'داخلي',
  terrace: 'تراس',
  garden: 'حديقة',
  dineIn: 'داخلي',
  takeaway: 'سفري',
  delivery: 'توصيل',
  cartOrders: 'السلة والطلبات',
  subtotal: 'المجموع الفرعي',
  tax: 'الضريبة',
  discount: 'الخصم',
  total: 'الإجمالي',
  sendOrder: 'إرسال إلى المطبخ والبار',
  shiftRequiredWarning: 'وردية الكاشير مغلقة. افتح وردية قبل إرسال الطلبات.',
  openShift: 'فتح وردية الكاشير',
  closeShift: 'إغلاق الوردية',
  kitchenItemsReady: 'الطلبات جاهزة',
  allOrders: 'جميع الطلبات',
  kitchen: 'المطبخ',
  barista: 'الباريستا',
  bakery: 'المخبز',
  completed: 'مكتمل',
  pending: 'قيد الانتظار',
  inProgress: 'قيد التحضير',
  readyForPickup: 'جاهز للاستلام',
  reports: 'التقارير',
  settings: 'الإعدادات',
  save: 'حفظ',
  cancel: 'إلغاء',
  print: 'طباعة',
};

const DICTS: Record<string, TranslationDict> = { en, so, ar };

let runtimeCustomTranslations: Record<string, Record<string, string>> = {};
let runtimeLanguages: { code: string; dir: 'ltr' | 'rtl' }[] = [
  { code: 'en', dir: 'ltr' },
  { code: 'so', dir: 'ltr' },
  { code: 'ar', dir: 'rtl' },
];

export function setRuntimeLanguageConfig(
  customTranslations?: Record<string, Record<string, string>>,
  availableLanguages?: { code: string; dir: 'ltr' | 'rtl' }[]
): void {
  runtimeCustomTranslations = customTranslations || {};
  if (availableLanguages && availableLanguages.length > 0) {
    runtimeLanguages = availableLanguages;
  }
}

export function getBuiltInDictionary(lang: string): TranslationDict {
  return DICTS[lang] ?? en;
}

export const TRANSLATION_KEYS: string[] = Object.keys(en);

export function t(lang: Language, key: string): string {
  const customOverride = runtimeCustomTranslations[lang]?.[key];
  if (typeof customOverride === 'string' && customOverride.trim().length > 0) {
    return customOverride;
  }
  return DICTS[lang]?.[key] ?? en[key] ?? key;
}

export function isRTL(lang: Language, availableLanguages?: { code: string; dir: 'ltr' | 'rtl' }[]): boolean {
  const list = availableLanguages && availableLanguages.length > 0 ? availableLanguages : runtimeLanguages;
  const found = list.find((l) => l.code === lang);
  if (found) return found.dir === 'rtl';
  return lang === 'ar';
}
