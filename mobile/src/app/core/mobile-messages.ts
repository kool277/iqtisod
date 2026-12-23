import type { Locale } from '@core/i18n'

/** Strings only the mobile app shows; everything else comes from the shared catalogs. */
const en = {
  more: 'More',
  recent: 'Recent records',
  seeAll: 'See all',
  showMore: 'Show more',
  fullTitle: 'Open the full version',
  fullBody: 'People, groups, vault settings, the audit log, exports, the sign-in check and help are in the full version. It opens the same vault in this browser.',
  nativeBody:
    'People, groups, vault settings, the audit log and exports are not in this app yet. To use them, download a backup here and import it at jaybi.uz. From then on the two copies change separately.',
  ownCopy: 'This app keeps its own vault on this phone. To bring in the vault from your browser, download a backup there and import it here.',
}

export type MobileMessages = typeof en
export type MobileKey = keyof MobileMessages

export const mobileMessages: Record<Locale, MobileMessages> = {
  en,
  ru: {
    more: 'Ещё',
    recent: 'Последние записи',
    seeAll: 'Показать все',
    showMore: 'Показать ещё',
    fullTitle: 'Открыть полную версию',
    fullBody: 'Люди, группы, настройки сейфа, журнал аудита, экспорт, проверка входа и справка находятся в полной версии. Она открывает тот же сейф в этом браузере.',
    nativeBody:
      'Людей, групп, настроек сейфа, журнала аудита и экспорта в этом приложении пока нет. Чтобы ими воспользоваться, скачайте здесь резервную копию и импортируйте её на jaybi.uz. После этого две копии меняются отдельно.',
    ownCopy: 'Это приложение хранит собственный сейф на этом телефоне. Чтобы перенести сейф из браузера, скачайте там резервную копию и импортируйте её здесь.',
  },
  'uz-Latn': {
    more: 'Yana',
    recent: 'Soʻnggi yozuvlar',
    seeAll: 'Hammasini koʻrish',
    showMore: 'Yana koʻrsatish',
    fullTitle: 'Toʻliq versiyani ochish',
    fullBody: 'Odamlar, guruhlar, seyf sozlamalari, audit jurnali, eksport, kirish tekshiruvi va yordam toʻliq versiyada. U shu brauzerdagi oʻsha seyfni ochadi.',
    nativeBody:
      'Odamlar, guruhlar, seyf sozlamalari, audit jurnali va eksport bu ilovada hozircha yoʻq. Ulardan foydalanish uchun shu yerda zaxira nusxani yuklab oling va jaybi.uz saytida import qiling. Shundan keyin ikki nusxa alohida oʻzgaradi.',
    ownCopy: 'Bu ilova oʻz seyfini shu telefonda saqlaydi. Brauzerdagi seyfni olib kelish uchun oʻsha yerda zaxira nusxani yuklab oling va shu yerda import qiling.',
  },
  'uz-Cyrl': {
    more: 'Яна',
    recent: 'Сўнгги ёзувлар',
    seeAll: 'Ҳаммасини кўриш',
    showMore: 'Яна кўрсатиш',
    fullTitle: 'Тўлиқ версияни очиш',
    fullBody: 'Одамлар, гуруҳлар, сейф созламалари, аудит журнали, экспорт, кириш текшируви ва ёрдам тўлиқ версияда. У шу браузердаги ўша сейфни очади.',
    nativeBody:
      'Одамлар, гуруҳлар, сейф созламалари, аудит журнали ва экспорт бу иловада ҳозирча йўқ. Улардан фойдаланиш учун шу ерда захира нусхани юклаб олинг ва jaybi.uz сайтида импорт қилинг. Шундан кейин икки нусха алоҳида ўзгаради.',
    ownCopy: 'Бу илова ўз сейфини шу телефонда сақлайди. Браузердаги сейфни олиб келиш учун ўша ерда захира нусхани юклаб олинг ва шу ерда импорт қилинг.',
  },
}
