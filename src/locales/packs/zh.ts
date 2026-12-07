import type { DeepPartial, LocaleMessages, LocalePackData } from '../types';

export const zhMessages: DeepPartial<LocaleMessages> = {
  toast: {
    allDataCleared: '所有数据已成功清除 ✓',
    backupSaved: '备份已下载 ✓',
    backupRestored: '备份恢复成功 ✓',
    deleteCancelled: '已取消删除',
    guestMode: '当前为访客模式',
    freePlanActive: '当前使用免费套餐',
    pinSet: '已设置 PIN 并锁定应用 🔒',
  },
  loading: {
    appStarting: '正在加载 NgweSarYin...',
    component: '正在加载组件...',
  },
  errors: {
    fileRead: '读取备份文件时出错',
  },
  common: {
    close: '关闭',
    cancel: '取消',
    save: '保存',
    upgrade: '升级',
    install: '安装',
    guest: '访客',
    lock: '锁定',
    lockedBadge: '已锁定',
    online: '在线',
    offline: '离线',
    version: '版本',
    languageTitle: '选择语言',
    chooseLanguageHint: '选择您的偏好语言',
    languageLabel: '语言',
    closeMenu: '关闭菜单',
    accountSettings: '帐户设置',
    retry: '重试',
    refresh: '刷新',
  },
  nav: {
    dailyEssentials: '日常必备',
    extraModules: '扩展模块',
    setupAndMore: '设置与更多',
    customize: '自定义',
    home: '首页',
    records: '记录',
    budget: '预算',
    reports: '报告',
    wallets: '钱包',
    debts: '债务',
    badges: '习惯徽章',
    categories: '分类',
    backupAndData: '备份与数据',
    learn: '学习',
    feedback: '反馈',
    plans: '套餐',
    vehicles: '车辆',
    shops: '商店',
    compare: '比价',
    newRecord: '记一笔',
    help: '帮助',
    tour: '引导教程',
  },
  privacy: {
    hideAll: '隐藏所有金额',
    showAll: '显示所有金额',
    hideShort: '隐藏金额',
    hiddenShort: '已隐藏',
    shieldActive: 'NgweSarYin — 隐私保护已开启',
  },
  theme: {
    dark: '深色',
    light: '浅色',
    switchToDark: '切换至深色模式',
    switchToLight: '切换至浅色模式',
  },
  quickEntry: {
    moreDetailsExpense: '更多详情（商品清单 · 商店 · 拆分）',
    moreDetailsIncome: '更多详情（拆分收入）',
    shoppingList: '购物清单',
  },
  feedback: {
    appReview: '⭐ 应用评价',
    featureRequest: '💡 功能建议',
    bugReport: '🐛 问题反馈',
    general: '💬 一般反馈',
  },
  account: {
    localBackupTitle: '本地文件备份 (JSON)',
    exportToFile: '导出数据',
    importFromFile: '导入数据',
    adminCenter: '管理控制中心',
    signInOrUpgrade: '登录 / 升级',
    languageSection: '语言',
  },
  sync: {
    queueAndFailed: '同步队列与待处理操作',
    trackerTitle: '云端同步状态与错误追踪',
    push: '上传',
    pull: '拉取',
    retryAndVerify: '重试并验证同步',
    quotaDashboardTitle: '云端配额状态',
    conflictResolution: '解决数据冲突',
  },
  wallet: {
    rateLive: '实时汇率',
    rateCached: '缓存汇率',
    rateDefault: '默认汇率',
  },
};

export async function loadZhPack(): Promise<LocalePackData> {
  const mod = await import('../../data/i18nTables');
  const pairs = new Map<string, string>();
  for (const [k, tuple] of mod.PAIRS.entries()) {
    if (tuple[1]) pairs.set(k, tuple[1]);
  }
  const templates = new Map<string, string>();
  for (const [k, row] of mod.TEMPLATE_TABLE.entries()) {
    if (row.zh) templates.set(k, row.zh);
  }
  return {
    code: 'zh',
    messages: zhMessages,
    pairs,
    templates,
  };
}
