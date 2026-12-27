import { PAIRS, TEMPLATE_TABLE } from './data/i18nTables';
import { thMessages } from './locales/packs/th';
import { zhMessages } from './locales/packs/zh';
import { seedLocaleTablesForTest } from './utils/i18nText';

seedLocaleTablesForTest(PAIRS, TEMPLATE_TABLE, { th: thMessages, zh: zhMessages });
