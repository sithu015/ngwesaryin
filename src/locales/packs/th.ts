import type { DeepPartial, LocaleMessages, LocalePackData } from '../types';

export const thMessages: DeepPartial<LocaleMessages> = {
  toast: {
    allDataCleared: 'ล้างข้อมูลทั้งหมดเรียบร้อยแล้ว ✓',
    backupSaved: 'ดาวน์โหลดข้อมูลสำรองแล้ว ✓',
    backupRestored: 'กู้คืนข้อมูลสำรองเรียบร้อยแล้ว ✓',
    deleteCancelled: 'ยกเลิกการลบแล้ว',
    guestMode: 'กำลังใช้งานในโหมดผู้เยี่ยมชม',
    freePlanActive: 'กำลังใช้งานแพ็กเกจฟรี',
    pinSet: 'ตั้งค่า PIN และล็อกแอปแล้ว 🔒',
  },
  loading: {
    appStarting: 'กำลังโหลด NgweSarYin...',
    component: 'กำลังโหลดคอมโพเนนต์...',
  },
  errors: {
    fileRead: 'เกิดข้อผิดพลาดในการอ่านไฟล์สำรอง',
  },
  common: {
    close: 'ปิด',
    cancel: 'ยกเลิก',
    save: 'บันทึก',
    upgrade: 'อัปเกรด',
    install: 'ติดตั้ง',
    guest: 'ผู้เยี่ยมชม',
    lock: 'ล็อก',
    lockedBadge: 'ล็อก',
    online: 'ออนไลน์',
    offline: 'ออฟไลน์',
    version: 'เวอร์ชัน',
    languageTitle: 'เลือกภาษา',
    chooseLanguageHint: 'เลือกภาษาที่คุณต้องการ',
    languageLabel: 'ภาษา',
    closeMenu: 'ปิดเมนู',
    accountSettings: 'ตั้งค่าบัญชี',
    retry: 'ลองอีกครั้ง',
    refresh: 'รีเฟรช',
  },
  nav: {
    dailyEssentials: 'ใช้งานประจำวัน',
    extraModules: 'โมดูลเพิ่มเติม',
    setupAndMore: 'ตั้งค่าและเพิ่มเติม',
    customize: 'เลือกใช้',
    home: 'หน้าหลัก',
    records: 'รายการ',
    budget: 'งบประมาณ',
    reports: 'รายงาน',
    wallets: 'กระเป๋าเงิน',
    debts: 'หนี้สิน',
    badges: 'เหรียญรางวัล',
    categories: 'หมวดหมู่',
    backupAndData: 'สำรองข้อมูล',
    learn: 'เรียนรู้',
    feedback: 'ข้อเสนอแนะ',
    plans: 'แพ็กเกจ',
    vehicles: 'ยานพาหนะ',
    shops: 'ร้านค้า',
    compare: 'เปรียบเทียบราคา',
    newRecord: 'เพิ่มรายการ',
    help: 'ช่วยเหลือ',
    tour: 'แนะนำใช้งาน',
  },
  privacy: {
    hideAll: 'ซ่อนยอดเงินทั้งหมด',
    showAll: 'แสดงยอดเงินทั้งหมด',
    hideShort: 'ซ่อนยอด',
    hiddenShort: 'ซ่อนอยู่',
    shieldActive: 'NgweSarYin — เปิดใช้โล่ความเป็นส่วนตัวแล้ว',
  },
  theme: {
    dark: 'มืด',
    light: 'สว่าง',
    switchToDark: 'สลับเป็นโหมดมืด',
    switchToLight: 'สลับเป็นโหมดสว่าง',
  },
  quickEntry: {
    moreDetailsExpense: 'รายละเอียดเพิ่มเติม (รายการ · ร้านค้า · แบ่งหมวด)',
    moreDetailsIncome: 'รายละเอียดเพิ่มเติม (แบ่งรายรับ)',
    shoppingList: 'รายการซื้อของ',
  },
  feedback: {
    appReview: '⭐ รีวิวแอป',
    featureRequest: '💡 เสนอฟีเจอร์',
    bugReport: '🐛 แจ้งปัญหา',
    general: '💬 ทั่วไป',
  },
  account: {
    localBackupTitle: 'สำรองข้อมูลในเครื่อง (ไฟล์ JSON)',
    exportToFile: 'ส่งออกข้อมูล',
    importFromFile: 'นำเข้าข้อมูล',
    adminCenter: 'ศูนย์จัดการผู้ดูแลระบบ',
    signInOrUpgrade: 'เข้าสู่ระบบ / อัปเกรด',
    languageSection: 'ภาษา',
  },
  sync: {
    queueAndFailed: 'คิวซิงค์และรายการที่รออัปโหลด',
    trackerTitle: 'สถานะการซิงค์และติดตามข้อผิดพลาด',
    push: 'อัปโหลด',
    pull: 'ดึงข้อมูล',
    retryAndVerify: 'ลองส่งและตรวจสอบอีกครั้ง',
    quotaDashboardTitle: 'สถานะการใช้งานโควต้า Cloud',
    conflictResolution: 'จัดการข้อมูลที่ขัดแย้ง',
  },
  wallet: {
    rateLive: 'อัตราปัจจุบัน',
    rateCached: 'อัตราที่บันทึกไว้',
    rateDefault: 'อัตราเริ่มต้น',
  },
};

export async function loadThPack(): Promise<LocalePackData> {
  const mod = await import('../../data/i18nTables');
  const pairs = new Map<string, string>();
  for (const [k, tuple] of mod.PAIRS.entries()) {
    if (tuple[0]) pairs.set(k, tuple[0]);
  }
  const templates = new Map<string, string>();
  for (const [k, row] of mod.TEMPLATE_TABLE.entries()) {
    if (row.th) templates.set(k, row.th);
  }
  return {
    code: 'th',
    messages: thMessages,
    pairs,
    templates,
  };
}
