import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  WeatherLocation,
  DetailedWeatherData,
  DayWeatherSummary,
  HourlyWeather,
} from '../types/weather';
import { Language } from '../types/calendar';
import {
  fetchWeatherWithFallback,
  getBestCachedWeatherForLocation,
  normalizeDetailedWeatherData,
  detectCurrentLocation,
  searchCities,
  getWeatherBackgroundClasses,
  analyzeFutureWeatherTrend,
  getSavedWeatherUnit,
  saveWeatherUnit,
  getFavoriteWeatherCities,
  toggleFavoriteWeatherCity,
  isSameWeatherLocation,
  POPULAR_CITIES,
} from '../utils/weatherService';
import { getExtraLabels, getLocaleCode, isRtlLanguage } from '../utils/i18n';
import { BACK_PRIORITY, useSystemBackLayer } from '../utils/systemBack';
import { useSearchHistory } from '../utils/searchHistory';
import { SearchHistoryBar } from './SearchHistoryBar';
import { CircleCloseButton } from './IosNavChrome';
import { ShimmerSkeleton } from './ShimmerSkeleton';
import {
  X,
  Search,
  RefreshCw,
  Wind,
  Droplets,
  Sunrise,
  Sunset,
  Eye,
  Gauge,
  Sun,
  Calendar,
  Sparkles,
  Thermometer,
  Star,
  WifiOff,
  Navigation,
} from 'lucide-react';

type ViewportLayoutMode = 'phone-portrait' | 'phone-landscape' | 'tablet';

interface WeatherModalCopy {
  syncing: string;
  localLabel: string;
  highShort: string;
  lowShort: string;
  hourlyTitle: string;
  nowLabel: string;
  rhShort: string;
  tenDayTitle: string;
  tapDetails: string;
  todayLabel: string;
  tomorrowLabel: string;
  precipLabel: string;
  maxWindLabel: string;
  viewDayBtn: string;
  addEventBtn: string;
  aqiTitle: string;
  uvTitle: string;
  sunPathTitle: string;
  dewLabel: string;
  pressureTitle: string;
  visibilityTitle: string;
  footerTitle: string;
  updatedPrefix: string;
  offlineSnapshot: string;
  favoritesTitle: string;
  favoritesLimitHint: string;
  searchToggleLabel: string;
  windDirs: [string, string, string, string, string, string, string, string];
  windLight: string;
  windMod: string;
  windBreezy: string;
  uvLevels: { low: [string, string]; mod: [string, string]; high: [string, string]; vhigh: [string, string] };
  aqiLevels: { good: [string, string]; mod: [string, string]; sens: [string, string]; bad: [string, string] };
  humDry: string;
  humComf: string;
  humHumid: string;
  pressHigh: string;
  pressLow: string;
  pressNorm: string;
  visClear: string;
  visGood: string;
  visLow: string;
  feelSame: string;
  feelCool: string;
  feelWarm: string;
  rainAt: (time: string, pct: number) => string;
  calmHum: (hum: number) => string;
  insightFmt: (cond: string, range: string, note: string, trend: string) => string;
}

function getWeatherModalCopy(lang: Language): WeatherModalCopy {
  if (lang === 'zh-CN') {
    return {
      syncing: '正在同步超本地气象遥测...',
      localLabel: '当地',
      highShort: '最高',
      lowShort: '最低',
      hourlyTitle: '24 小时逐时预报',
      nowLabel: '现在',
      rhShort: '湿度',
      tenDayTitle: '10 日天气预报',
      tapDetails: '点击展开每日详情',
      todayLabel: '今天',
      tomorrowLabel: '明天',
      precipLabel: '降水',
      maxWindLabel: '最大风',
      viewDayBtn: '查看日程',
      addEventBtn: '安排日程',
      aqiTitle: '空气质量指数 (US AQI)',
      uvTitle: '紫外线指数',
      sunPathTitle: '日出与日落',
      dewLabel: '露点',
      pressureTitle: '气压',
      visibilityTitle: '能见度与体感',
      footerTitle: '实时气象与空气质量遥测',
      updatedPrefix: '更新于 ',
      offlineSnapshot: '离线快照',
      favoritesTitle: '常用城市（一键切换 · 最多5个）',
      favoritesLimitHint: '最多收藏 5 个常用城市',
      searchToggleLabel: '切换城市',
      windDirs: ['北风', '东北风', '东风', '东南风', '南风', '西南风', '西风', '西北风'],
      windLight: '1-2级 轻风',
      windMod: '3-4级 和风',
      windBreezy: '5级+ 清劲风',
      uvLevels: {
        low: ['弱', '无需特殊防晒'],
        mod: ['中等', '外出建议佩戴墨镜'],
        high: ['强', '建议涂抹防晒霜'],
        vhigh: ['极强', '正午尽量减少暴晒'],
      },
      aqiLevels: {
        good: ['优', '空气洁净，极适宜户外运动'],
        mod: ['良', '空气质量可接受，适宜日常出行'],
        sens: ['轻度敏感', '敏感人群减少长时间高强度户外活动'],
        bad: ['较差', '建议外出佩戴防护口罩'],
      },
      humDry: '空气较干燥，注意补水',
      humComf: '湿度适中，体感清爽舒适',
      humHumid: '湿度较高，略感潮润',
      pressHigh: '高压控场，天气较为稳定',
      pressLow: '低压系统影响，多变天气',
      pressNorm: '标准大气压范围，气流平稳',
      visClear: '视野通透清晰',
      visGood: '视野良好',
      visLow: '能见度偏低',
      feelSame: '体感温度与实测气温基本一致',
      feelCool: '受风寒效应影响，体感略凉',
      feelWarm: '湿度与日照使体感偏暖',
      rainAt: (time, pct) => `约 ${time} 起降水概率升至 ${pct}%，出行建议随身带伞`,
      calmHum: (hum) => `体感温润舒适，当前湿度 ${hum}%`,
      insightFmt: (cond, range, note, trend) => `今日${cond}${range ? `，全天 ${range}` : ''}；${note}。${trend}。`,
    };
  }
  if (lang === 'zh-TW') {
    return {
      syncing: '正在同步超本地氣象遙測...',
      localLabel: '當地',
      highShort: '最高',
      lowShort: '最低',
      hourlyTitle: '24 小時逐時預報',
      nowLabel: '現在',
      rhShort: '濕度',
      tenDayTitle: '10 日天氣預報',
      tapDetails: '點擊展開每日詳情',
      todayLabel: '今天',
      tomorrowLabel: '明天',
      precipLabel: '降水',
      maxWindLabel: '最大風',
      viewDayBtn: '檢視日程',
      addEventBtn: '安排日程',
      aqiTitle: '空氣品質指標 (US AQI)',
      uvTitle: '紫外線指數',
      sunPathTitle: '日出與日落',
      dewLabel: '露點',
      pressureTitle: '氣壓',
      visibilityTitle: '能見度與體感',
      footerTitle: '即時氣象與空氣品質遙測',
      updatedPrefix: '更新於 ',
      offlineSnapshot: '離線快照',
      favoritesTitle: '常用城市（一鍵切換 · 最多5個）',
      favoritesLimitHint: '最多收藏 5 個常用城市',
      searchToggleLabel: '切換城市',
      windDirs: ['北風', '東北風', '東風', '東南風', '南風', '西南風', '西風', '西北風'],
      windLight: '1-2級 輕風',
      windMod: '3-4級 和風',
      windBreezy: '5級+ 強風',
      uvLevels: {
        low: ['弱', '無需特殊防曬'],
        mod: ['中等', '外出建議佩戴太陽眼鏡'],
        high: ['強', '建議塗抹防曬乳'],
        vhigh: ['極強', '正午盡量減少曝曬'],
      },
      aqiLevels: {
        good: ['優', '空氣潔淨，極適合戶外運動'],
        mod: ['良', '空氣品質可接受，適合日常外出'],
        sens: ['輕度敏感', '敏感族群減少長時間高強度戶外活動'],
        bad: ['較差', '建議外出佩戴防護口罩'],
      },
      humDry: '空氣較乾燥，注意補水',
      humComf: '濕度適中，體感清爽舒適',
      humHumid: '濕度較高，略感潮濕',
      pressHigh: '高壓籠罩，天氣較為穩定',
      pressLow: '低壓系統影響，天氣多變',
      pressNorm: '標準大氣壓範圍，氣流平穩',
      visClear: '視野通透清晰',
      visGood: '視野良好',
      visLow: '能見度偏低',
      feelSame: '體感溫度與實測氣溫基本一致',
      feelCool: '受風寒效應影響，體感略涼',
      feelWarm: '濕度與日照使體感偏暖',
      rainAt: (time, pct) => `約 ${time} 起降雨機率升至 ${pct}%，外出建議攜帶雨具`,
      calmHum: (hum) => `體感溫潤舒適，目前濕度 ${hum}%`,
      insightFmt: (cond, range, note, trend) => `今日${cond}${range ? `，全天 ${range}` : ''}；${note}。${trend}。`,
    };
  }
  if (lang === 'ja') {
    return {
      syncing: '天気データを同期中...',
      localLabel: '現地',
      highShort: '最高',
      lowShort: '最低',
      hourlyTitle: '24時間予報',
      nowLabel: '現在',
      rhShort: '湿度',
      tenDayTitle: '10日間予報',
      tapDetails: 'タップして詳細を表示',
      todayLabel: '今日',
      tomorrowLabel: '明日',
      precipLabel: '降水',
      maxWindLabel: '最大風速',
      viewDayBtn: '予定を見る',
      addEventBtn: '予定を追加',
      aqiTitle: '大気質指数 (US AQI)',
      uvTitle: 'UV指数',
      sunPathTitle: '日の出・日の入り',
      dewLabel: '露点',
      pressureTitle: '気圧',
      visibilityTitle: '視程と体感',
      footerTitle: 'リアルタイム気象・大気質データ',
      updatedPrefix: '更新: ',
      offlineSnapshot: 'オフライン',
      favoritesTitle: 'よく見る都市（最大5件）',
      favoritesLimitHint: '最大5件まで登録できます',
      searchToggleLabel: '都市を変更',
      windDirs: ['北', '北東', '東', '南東', '南', '南西', '西', '北西'],
      windLight: '穏やかな風',
      windMod: 'やや強い風',
      windBreezy: '強風',
      uvLevels: {
        low: ['弱い', '特別なUV対策は不要です'],
        mod: ['中程度', '日中はサングラス推奨'],
        high: ['強い', 'SPF30+の日焼け止めを推奨'],
        vhigh: ['非常に強い', '正午の直射日光を避けてください'],
      },
      aqiLevels: {
        good: ['良好', '空気がきれいで屋外活動に最適'],
        mod: ['普通', '通常の外出に適しています'],
        sens: ['やや不健康', '敏感な方は長時間の運動を控えてください'],
        bad: ['不健康', '外出時はマスクの着用を推奨'],
      },
      humDry: '乾燥気味ですので水分補給を',
      humComf: '快適な湿度です',
      humHumid: 'やや蒸し暑い湿度です',
      pressHigh: '高気圧に覆われ安定した空模様',
      pressLow: '低気圧の影響で変化しやすい天気',
      pressNorm: '標準的な気圧で穏やかな気流',
      visClear: '見通しは非常に良好',
      visGood: '良好な視程',
      visLow: '視程がやや低下',
      feelSame: '体感温度は実測とほぼ同じです',
      feelCool: '風により体感はやや涼しめです',
      feelWarm: '湿度と日差しで暖かく感じます',
      rainAt: (time, pct) => `${time}頃に降水確率が${pct}%まで上昇します`,
      calmHum: (hum) => `湿度${hum}%で過ごしやすい陽気です`,
      insightFmt: (cond, range, note, trend) => `本日は${cond}${range ? `（${range}）` : ''}。${note}。${trend}。`,
    };
  }
  if (lang === 'ko') {
    return {
      syncing: '실시간 기상 데이터 동기화 중...',
      localLabel: '현지',
      highShort: '최고',
      lowShort: '최저',
      hourlyTitle: '24시간 예보',
      nowLabel: '지금',
      rhShort: '습도',
      tenDayTitle: '10일 예보',
      tapDetails: '날짜를 눌러 상세 보기',
      todayLabel: '오늘',
      tomorrowLabel: '내일',
      precipLabel: '강수',
      maxWindLabel: '최대 풍속',
      viewDayBtn: '일정 보기',
      addEventBtn: '일정 추가',
      aqiTitle: '대기질 지수 (US AQI)',
      uvTitle: '자외선 지수',
      sunPathTitle: '일출 및 일몰',
      dewLabel: '이슬점',
      pressureTitle: '기압',
      visibilityTitle: '가시거리 및 체감',
      footerTitle: '실시간 기상 및 대기질 관측',
      updatedPrefix: '업데이트 ',
      offlineSnapshot: '오프라인 스냅샷',
      favoritesTitle: '즐겨찾는 도시 (최대 5개)',
      favoritesLimitHint: '최대 5개까지 저장할 수 있습니다',
      searchToggleLabel: '도시 변경',
      windDirs: ['북풍', '북동풍', '동풍', '남동풍', '남풍', '남서풍', '서풍', '북서풍'],
      windLight: '약한 바람',
      windMod: '보통 바람',
      windBreezy: '강한 바람',
      uvLevels: {
        low: ['낮음', '별도 자외선 차단 불필요'],
        mod: ['보통', '한낮 선글라스 착용 권장'],
        high: ['높음', '자외선 차단제 사용 권장'],
        vhigh: ['매우 높음', '한낮 직사광선 피하기'],
      },
      aqiLevels: {
        good: ['좋음', '공기가 맑아 야외 활동에 최적'],
        mod: ['보통', '일상 외출에 무난한 대기질'],
        sens: ['민감군 주의', '민감군은 장시간 야외 활동 자제'],
        bad: ['나쁨', '외출 시 마스크 착용 권장'],
      },
      humDry: '건조한 편이니 수분 섭취에 유의하세요',
      humComf: '쾌적한 습도입니다',
      humHumid: '다소 습한 날씨입니다',
      pressHigh: '고기압 영향으로 맑고 안정적',
      pressLow: '저기압 영향으로 변화가 잦은 날씨',
      pressNorm: '표준 기압 범위로 안정적',
      visClear: '시야가 매우 맑음',
      visGood: '양호한 가시거리',
      visLow: '가시거리 다소 낮음',
      feelSame: '체감 온도가 실제 기온과 비슷합니다',
      feelCool: '바람 영향으로 다소 서늘하게 느껴집니다',
      feelWarm: '습도와 햇볕으로 더 따뜻하게 느껴집니다',
      rainAt: (time, pct) => `${time}경 강수 확률이 ${pct}%까지 올라갑니다`,
      calmHum: (hum) => `습도 ${hum}%로 쾌적한 상태입니다`,
      insightFmt: (cond, range, note, trend) => `오늘 ${cond}${range ? ` (${range})` : ''}. ${note}. ${trend}.`,
    };
  }
  if (lang === 'fr') {
    return {
      syncing: 'Synchronisation météo...',
      localLabel: 'Local',
      highShort: 'Max',
      lowShort: 'Min',
      hourlyTitle: 'Prévisions horaires',
      nowLabel: 'Maint.',
      rhShort: 'Hum.',
      tenDayTitle: 'Prévisions sur 10 jours',
      tapDetails: 'Appuyer pour les détails',
      todayLabel: "Aujourd'hui",
      tomorrowLabel: 'Demain',
      precipLabel: 'Précip.',
      maxWindLabel: 'Vent max',
      viewDayBtn: 'Voir le jour',
      addEventBtn: 'Ajouter',
      aqiTitle: "Qualité de l'air (US AQI)",
      uvTitle: 'Indice UV',
      sunPathTitle: 'Soleil',
      dewLabel: 'Rosée',
      pressureTitle: 'Pression',
      visibilityTitle: 'Visibilité & Ressenti',
      footerTitle: "Météo et qualité de l'air en direct",
      updatedPrefix: 'Mis à jour ',
      offlineSnapshot: 'Hors ligne',
      favoritesTitle: 'Villes favorites (max 5)',
      favoritesLimitHint: 'Maximum 5 villes favorites',
      searchToggleLabel: 'Changer de ville',
      windDirs: ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'],
      windLight: 'Brise légère',
      windMod: 'Vent modéré',
      windBreezy: 'Vent soutenu',
      uvLevels: {
        low: ['Faible', 'Protection minimale requise'],
        mod: ['Modéré', 'Lunettes de soleil conseillées'],
        high: ['Élevé', 'Crème solaire SPF 30+ conseillée'],
        vhigh: ['Très élevé', 'Évitez le soleil de midi'],
      },
      aqiLevels: {
        good: ['Bon', 'Air pur, idéal en extérieur'],
        mod: ['Modéré', "Qualité d'air acceptable"],
        sens: ['Sensible', 'Limitez les efforts prolongés'],
        bad: ['Mauvais', 'Masque conseillé à l’extérieur'],
      },
      humDry: 'Air plutôt sec aujourd’hui',
      humComf: 'Humidité confortable',
      humHumid: 'Conditions humides',
      pressHigh: 'Haute pression, ciel stable',
      pressLow: 'Basse pression, temps changeant',
      pressNorm: 'Pression atmosphérique normale',
      visClear: 'Visibilité parfaite',
      visGood: 'Bonne visibilité',
      visLow: 'Visibilité réduite',
      feelSame: 'Ressenti proche de la température réelle',
      feelCool: 'Le vent rafraîchit le ressenti',
      feelWarm: 'Ressenti plus chaud avec l’humidité',
      rainAt: (time, pct) => `Risque de pluie de ${pct}% vers ${time}`,
      calmHum: (hum) => `Conditions agréables (${hum}% d'humidité)`,
      insightFmt: (cond, range, note, trend) => `${cond} aujourd'hui${range ? ` (${range})` : ''}. ${note}. ${trend}.`,
    };
  }
  if (lang === 'ru') {
    return {
      syncing: 'Синхронизация погоды...',
      localLabel: 'Местн.',
      highShort: 'Макс',
      lowShort: 'Мин',
      hourlyTitle: 'Почасовой прогноз',
      nowLabel: 'Сейчас',
      rhShort: 'Влаж.',
      tenDayTitle: 'Прогноз на 10 дней',
      tapDetails: 'Нажмите для подробностей',
      todayLabel: 'Сегодня',
      tomorrowLabel: 'Завтра',
      precipLabel: 'Осадки',
      maxWindLabel: 'Макс. ветер',
      viewDayBtn: 'К дню',
      addEventBtn: 'Добавить',
      aqiTitle: 'Качество воздуха (US AQI)',
      uvTitle: 'УФ-индекс',
      sunPathTitle: 'Солнце',
      dewLabel: 'Точка росы',
      pressureTitle: 'Давление',
      visibilityTitle: 'Видимость и ощущение',
      footerTitle: 'Погода и качество воздуха онлайн',
      updatedPrefix: 'Обновлено ',
      offlineSnapshot: 'Офлайн-снимок',
      favoritesTitle: 'Избранные города (до 5)',
      favoritesLimitHint: 'Максимум 5 городов',
      searchToggleLabel: 'Сменить город',
      windDirs: ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'],
      windLight: 'Лёгкий ветер',
      windMod: 'Умеренный ветер',
      windBreezy: 'Свежий ветер',
      uvLevels: {
        low: ['Низкий', 'Особая защита не нужна'],
        mod: ['Умеренный', 'Рекомендуются очки днём'],
        high: ['Высокий', 'Используйте SPF 30+'],
        vhigh: ['Очень высокий', 'Избегайте солнца в полдень'],
      },
      aqiLevels: {
        good: ['Хорошо', 'Чистый воздух, идеально для прогулок'],
        mod: ['Умеренно', 'Приемлемое качество воздуха'],
        sens: ['Чувств.', 'Ограничьте долгие нагрузки'],
        bad: ['Плохо', 'Рекомендуется маска на улице'],
      },
      humDry: 'Воздух сухой, пейте воду',
      humComf: 'Комфортная влажность',
      humHumid: 'Повышенная влажность',
      pressHigh: 'Высокое давление, стабильно',
      pressLow: 'Низкое давление, переменчиво',
      pressNorm: 'Нормальное атмосферное давление',
      visClear: 'Отличная видимость',
      visGood: 'Хорошая видимость',
      visLow: 'Сниженная видимость',
      feelSame: 'Ощущается как фактическая температура',
      feelCool: 'Из-за ветра ощущается прохладнее',
      feelWarm: 'Влажность делает воздух теплее',
      rainAt: (time, pct) => `Вероятность осадков ${pct}% около ${time}`,
      calmHum: (hum) => `Комфортные условия, влажность ${hum}%`,
      insightFmt: (cond, range, note, trend) => `Сегодня ${cond}${range ? ` (${range})` : ''}. ${note}. ${trend}.`,
    };
  }
  if (lang === 'fa') {
    return {
      syncing: 'در حال همگام‌سازی هواشناسی...',
      localLabel: 'محلی',
      highShort: 'بیشینه',
      lowShort: 'کمینه',
      hourlyTitle: 'پیش‌بینی ساعتی',
      nowLabel: 'اکنون',
      rhShort: 'رطوبت',
      tenDayTitle: 'پیش‌بینی ۱۰ روزه',
      tapDetails: 'برای جزئیات ضربه بزنید',
      todayLabel: 'امروز',
      tomorrowLabel: 'فردا',
      precipLabel: 'بارش',
      maxWindLabel: 'بیشینه باد',
      viewDayBtn: 'مشاهده روز',
      addEventBtn: 'افزودن رویداد',
      aqiTitle: 'شاخص کیفیت هوا (US AQI)',
      uvTitle: 'شاخص UV',
      sunPathTitle: 'مسیر خورشید',
      dewLabel: 'نقطه شبنم',
      pressureTitle: 'فشار هوا',
      visibilityTitle: 'دید و دمای حس‌شده',
      footerTitle: 'وضعیت زنده هوا و کیفیت هوا',
      updatedPrefix: 'به‌روزرسانی ',
      offlineSnapshot: 'نمای آفلاین',
      favoritesTitle: 'شهرهای برگزیده (حداکثر ۵)',
      favoritesLimitHint: 'حداکثر ۵ شهر برگزیده',
      searchToggleLabel: 'تغییر شهر',
      windDirs: ['شمال', 'شمال‌شرق', 'شرق', 'جنوب‌شرق', 'جنوب', 'جنوب‌غرب', 'غرب', 'شمال‌غرب'],
      windLight: 'نسیم ملایم',
      windMod: 'باد متوسط',
      windBreezy: 'باد تند',
      uvLevels: {
        low: ['کم', 'نیازی به محافظت ویژه نیست'],
        mod: ['متوسط', 'عینک آفتابی توصیه می‌شود'],
        high: ['زیاد', 'کرم ضدآفتاب SPF 30+ بزنید'],
        vhigh: ['بسیار زیاد', 'از آفتاب ظهر دوری کنید'],
      },
      aqiLevels: {
        good: ['پاک', 'هوای تمیز و عالی برای ورزش'],
        mod: ['سالم', 'کیفیت هوای قابل قبول'],
        sens: ['ناسالم حساس', 'گروه‌های حساس فعالیت را محدود کنند'],
        bad: ['ناسالم', 'استفاده از ماسک توصیه می‌شود'],
      },
      humDry: 'هوا خشک است، آب بنوشید',
      humComf: 'رطوبت مطبوع',
      humHumid: 'هوای مرطوب',
      pressHigh: 'فشار بالا، آسمان پایدار',
      pressLow: 'سامانه کم‌فشار، هوای متغیر',
      pressNorm: 'فشار جو در محدوده طبیعی',
      visClear: 'دید کاملاً شفاف',
      visGood: 'دید خوب',
      visLow: 'کاهش دید',
      feelSame: 'دمای حس‌شده نزدیک به دمای واقعی',
      feelCool: 'وزش باد هوا را خنک‌تر نشان می‌دهد',
      feelWarm: 'رطوبت هوا را گرم‌تر نشان می‌دهد',
      rainAt: (time, pct) => `احتمال بارش ${pct}% حوالی ساعت ${time}`,
      calmHum: (hum) => `شرایط متعادل با رطوبت ${hum}%`,
      insightFmt: (cond, range, note, trend) => `امروز ${cond}${range ? ` (${range})` : ''}. ${note}. ${trend}.`,
    };
  }
  if (lang === 'mn') {
    return {
      syncing: 'Цаг агаарын мэдээ татаж байна...',
      localLabel: 'Орон нутаг',
      highShort: 'Их',
      lowShort: 'Бага',
      hourlyTitle: '24 цагийн төлөв',
      nowLabel: 'Одоо',
      rhShort: 'Чийг',
      tenDayTitle: '10 хоногийн төлөв',
      tapDetails: 'Дэлгэрэнгүй харах',
      todayLabel: 'Өнөөдөр',
      tomorrowLabel: 'Маргааш',
      precipLabel: 'Хур тунадас',
      maxWindLabel: 'Дээд салхи',
      viewDayBtn: 'Өдөр харах',
      addEventBtn: 'Үйл явдал',
      aqiTitle: 'Агаарын чанар (US AQI)',
      uvTitle: 'Хэт ягаан туяа',
      sunPathTitle: 'Нар мандах ба жаргах',
      dewLabel: 'Шүүдэр',
      pressureTitle: 'Даралт',
      visibilityTitle: 'Үзэгдэх орчин',
      footerTitle: 'Шууд цаг агаар ба агаарын чанар',
      updatedPrefix: 'Шинэчилсэн ',
      offlineSnapshot: 'Офлайн хуулбар',
      favoritesTitle: 'Онцлох хотууд (5 хүртэл)',
      favoritesLimitHint: 'Хамгийн ихдээ 5 хот хадгална',
      searchToggleLabel: 'Хот солих',
      windDirs: ['Хойд', 'Зүүн хойд', 'Зүүн', 'Зүүн өмнөд', 'Өмнөд', 'Баруун өмнөд', 'Баруун', 'Баруун хойд'],
      windLight: 'Зөөлөн сэвшээ',
      windMod: 'Дунд зэрэг салхи',
      windBreezy: 'Ширүүн салхи',
      uvLevels: {
        low: ['Бага', 'Тусгай хамгаалалт шаардлагагүй'],
        mod: ['Дунд', 'Өдөр нарны шил зүүнэ үү'],
        high: ['Их', 'SPF 30+ тос түрхэнэ үү'],
        vhigh: ['Маш их', 'Үд дундын нарнаас зайлсхий'],
      },
      aqiLevels: {
        good: ['Сайн', 'Цэвэр агаар, гадаа гарахад таатай'],
        mod: ['Дунд', 'Агаарын чанар хэвийн'],
        sens: ['Мэдрэмтгий', 'Урт хугацааны ачааллыг багасга'],
        bad: ['Муу', 'Гадаа амны хаалт зүүхийг зөвлөе'],
      },
      humDry: 'Агаар хуурай, ус сайн уугаарай',
      humComf: 'Тааламжтай чийгшил',
      humHumid: 'Чийглэг цаг агаар',
      pressHigh: 'Өндөр даралт, тогтуун тэнгэр',
      pressLow: 'Бага даралт, хувьсамтгай',
      pressNorm: 'Хэвийн агаарын даралт',
      visClear: 'Үзэгдэх орчин маш цэлмэг',
      visGood: 'Сайн үзэгдэх орчин',
      visLow: 'Үзэгдэх орчин багассан',
      feelSame: 'Мэдрэгдэх дулаан бодиттой ойролцоо',
      feelCool: 'Салхины улмаас илүү сэрүүхэн',
      feelWarm: 'Чийгшлийн улмаас илүү дулаан',
      rainAt: (time, pct) => `${time} орчим хур тунадасны магадлал ${pct}%`,
      calmHum: (hum) => `Тааламжтай, чийгшил ${hum}%`,
      insightFmt: (cond, range, note, trend) => `Өнөөдөр ${cond}${range ? ` (${range})` : ''}. ${note}. ${trend}.`,
    };
  }
  if (lang === 'ug') {
    return {
      syncing: 'ھاۋا رايى سانلىق مەلۇماتى ماسقەدەملىنىۋاتىدۇ...',
      localLabel: 'يەرلىك',
      highShort: 'يۇقىرى',
      lowShort: 'تۆۋەن',
      hourlyTitle: '24 سائەتلىك مەلۇمات',
      nowLabel: 'ھازىر',
      rhShort: 'نەملىك',
      tenDayTitle: '10 كۈنلۈك مەلۇمات',
      tapDetails: 'تەپسىلاتىنى كۆرۈش ئۈچۈن بېسىڭ',
      todayLabel: 'بۈگۈن',
      tomorrowLabel: 'ئەتە',
      precipLabel: 'ھۆل-يېغىن',
      maxWindLabel: 'ئەڭ چوڭ شامال',
      viewDayBtn: 'كۈنتەرتىپ',
      addEventBtn: 'قوشۇش',
      aqiTitle: 'ھاۋا سۈپىتى كۆرسەتكۈچى (US AQI)',
      uvTitle: 'ئۇلترا بىنەپشە نۇر',
      sunPathTitle: 'كۈن چىقىش ۋە پېتىش',
      dewLabel: 'شەبنەم نۇقتىسى',
      pressureTitle: 'ئاتموسفېرا بېسىمى',
      visibilityTitle: 'كۆرۈش دەرىجىسى ۋە سېزىم',
      footerTitle: 'نەق مەيدان ھاۋا رايى ۋە ھاۋا سۈپىتى',
      updatedPrefix: 'يېڭىلاندى ',
      offlineSnapshot: 'تورسىز سۈرەت',
      favoritesTitle: 'كۆپ ئىشلىتىلىدىغان شەھەرلەر (5 كىچە)',
      favoritesLimitHint: 'ئەڭ كۆپ 5 شەھەر ساقلىنىدۇ',
      searchToggleLabel: 'شەھەر ئالماشتۇرۇش',
      windDirs: ['شىمال', 'شەرقىي شىمال', 'شەرق', 'شەرقىي جەنۇب', 'جەنۇب', 'غەربىي جەنۇب', 'غەرب', 'غەربىي شىمال'],
      windLight: 'يېنىك شامال',
      windMod: 'ئوتتۇراھال شامال',
      windBreezy: 'كۈچلۈك شامال',
      uvLevels: {
        low: ['تۆۋەن', 'ئالاھىدە قوغدىنىش ھاجەتسىز'],
        mod: ['ئوتتۇرا', 'كۈن نۇرى كۆزئەينىكى تەۋسىيە'],
        high: ['كۈچلۈك', 'ئاپتاپتىن ساقلىنىش مەلھىمى سۈركەڭ'],
        vhigh: ['ناھايىتى كۈچلۈك', 'چۈشتە كۈندىن ساقلىنىڭ'],
      },
      aqiLevels: {
        good: ['ياخشى', 'ھاۋا ساپ، سىرتقا چىقىشقا ماس كېلىدۇ'],
        mod: ['ئوتتۇراھال', 'ھاۋا سۈپىتى قوبۇل قىلغىدەك'],
        sens: ['سەزگۈر', 'ئۇزاق ۋاقىتلىق ھەرىكەتنى ئازايتىڭ'],
        bad: ['ناچار', 'سىرتتا ماسكا تاقاش تەۋسىيە'],
      },
      humDry: 'ھاۋا قۇرغاق، كۆپرەك سۇ ئىچىڭ',
      humComf: 'نەملىك مۇۋاپىق',
      humHumid: 'نەملىك بىرئاز يۇقىرى',
      pressHigh: 'يۇقىرى بېسىم، ھاۋا تۇراقلىق',
      pressLow: 'تۆۋەن بېسىم، ھاۋا ئۆزگىرىشچان',
      pressNorm: 'نورمال ئاتموسفېرا بېسىمى',
      visClear: 'كۆرۈش دەرىجىسى ناھايىتى سۈزۈك',
      visGood: 'كۆرۈش دەرىجىسى ياخشى',
      visLow: 'كۆرۈش دەرىجىسى سەل تۆۋەن',
      feelSame: 'سېزىم تېمپېراتۇرىسى ئەمەلىيگە يېقىن',
      feelCool: 'شامال سەۋەبىدىن سەل سالقىن تۇيۇلىدۇ',
      feelWarm: 'نەملىك سەۋەبىدىن ئىللىقراق تۇيۇلىدۇ',
      rainAt: (time, pct) => `${time} ئەتراپىدا يامغۇر ئېھتىماللىقى ${pct}% بولىدۇ`,
      calmHum: (hum) => `مۇۋاپىق شارائىت، نەملىك ${hum}%`,
      insightFmt: (cond, range, note, trend) => `بۈگۈن ${cond}${range ? ` (${range})` : ''}. ${note}. ${trend}.`,
    };
  }
  return {
    syncing: 'Syncing hyperlocal weather...',
    localLabel: 'Local',
    highShort: 'H',
    lowShort: 'L',
    hourlyTitle: 'Hourly Forecast',
    nowLabel: 'Now',
    rhShort: 'RH',
    tenDayTitle: '10-Day Forecast',
    tapDetails: 'Tap day for details',
    todayLabel: 'Today',
    tomorrowLabel: 'Tomorrow',
    precipLabel: 'Precip',
    maxWindLabel: 'Max Wind',
    viewDayBtn: 'View Day',
    addEventBtn: 'Add Event',
    aqiTitle: 'Air Quality (US AQI)',
    uvTitle: 'UV Index',
    sunPathTitle: 'Sun Path',
    dewLabel: 'Dew',
    pressureTitle: 'Pressure',
    visibilityTitle: 'Visibility & Feel',
    footerTitle: 'Live Weather & Air Quality',
    updatedPrefix: 'Updated ',
    offlineSnapshot: 'Offline Snapshot',
    favoritesTitle: 'Saved Cities (up to 5)',
    favoritesLimitHint: 'Up to 5 favorite cities',
    searchToggleLabel: 'Switch City',
    windDirs: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
    windLight: 'Light breeze',
    windMod: 'Moderate',
    windBreezy: 'Breezy',
    uvLevels: {
      low: ['Low', 'Minimal sun protection needed'],
      mod: ['Moderate', 'Sunglasses advised midday'],
      high: ['High', 'Use SPF 30+ sunscreen'],
      vhigh: ['Very High', 'Avoid peak midday sun'],
    },
    aqiLevels: {
      good: ['Good', 'Clean air, great for outdoor exercise'],
      mod: ['Moderate', 'Acceptable air quality'],
      sens: ['Sensitive', 'Sensitive groups limit prolonged exertion'],
      bad: ['Unhealthy', 'Mask advised outdoors'],
    },
    humDry: 'Dry air today',
    humComf: 'Comfortable humidity',
    humHumid: 'Humid conditions',
    pressHigh: 'High pressure, stable sky',
    pressLow: 'Low pressure system',
    pressNorm: 'Normal atmospheric pressure',
    visClear: 'Crystal clear',
    visGood: 'Good visibility',
    visLow: 'Reduced visibility',
    feelSame: 'Feels like actual temperature',
    feelCool: 'Wind chill makes it feel cooler',
    feelWarm: 'Humidity makes it feel warmer',
    rainAt: (time, pct) => `Rain chance rises to ${pct}% around ${time}`,
    calmHum: (hum) => `Comfortable conditions with ${hum}% humidity`,
    insightFmt: (cond, range, note, trend) => `${cond} today${range ? ` (${range})` : ''}. ${note}. ${trend}.`,
  };
}

interface WeatherModalProps {
  isOpen: boolean;
  onClose: () => void;
  targetDateStr: string;
  location: WeatherLocation;
  onUpdateLocation: (location: WeatherLocation) => void;
  language: Language;
  offlineMode?: boolean;
  onNavigateToDay?: (date: Date) => void;
}

const PixelWeatherIllustration: React.FC<{ code: number; isDay?: boolean; size?: 'md' | 'sm' }> = ({
  code,
  isDay = true,
  size = 'sm',
}) => {
  const dimClass = size === 'md' ? 'w-7 h-7' : 'w-6 h-6';

  if (code === 0) {
    if (!isDay) {
      return (
        <svg viewBox="0 0 80 80" className={dimClass} aria-hidden="true">
          <defs>
            <linearGradient id="pxMoonBodySm" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#F8FAFC" />
              <stop offset="100%" stopColor="#CBD5E1" />
            </linearGradient>
          </defs>
          <path
            d="M47 16C34.8 18 26 28.5 26 41c0 13.8 11.2 25 25 25 6.8 0 13-2.7 17.5-7.1-2.5.7-5.2 1.1-8 1.1-13.8 0-25-11.2-25-25 0-7.5 3.3-14.2 8.5-18.8.9-.1 2-.2 3-.2z"
            fill="url(#pxMoonBodySm)"
          />
          <circle cx="62" cy="22" r="2.2" fill="#E2E8F0" />
          <circle cx="20" cy="24" r="1.5" fill="#E2E8F0" opacity="0.75" />
        </svg>
      );
    }
    return (
      <svg viewBox="0 0 80 80" className={dimClass} aria-hidden="true">
        <defs>
          <linearGradient id="pxSunDiscSm" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FEF08A" />
            <stop offset="55%" stopColor="#FACC15" />
            <stop offset="100%" stopColor="#F97316" />
          </linearGradient>
        </defs>
        <circle cx="40" cy="40" r="22" fill="url(#pxSunDiscSm)" />
      </svg>
    );
  }

  if (code === 1 || code === 2) {
    const partSunGradId = isDay ? 'pxPartSunDay' : 'pxPartSunNight';
    return (
      <svg viewBox="0 0 80 80" className={dimClass} aria-hidden="true">
        <defs>
          <linearGradient id={partSunGradId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={isDay ? '#FEF08A' : '#E2E8F0'} />
            <stop offset="100%" stopColor={isDay ? '#F97316' : '#94A3B8'} />
          </linearGradient>
          <linearGradient id="pxCloud1" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="100%" stopColor="#DCE8F8" />
          </linearGradient>
        </defs>
        {isDay ? (
          <circle cx="52" cy="27" r="15" fill={`url(#${partSunGradId})`} />
        ) : (
          <path
            d="M55 13c-6.8 1.2-12 7.1-12 14.3 0 8 6.5 14.5 14.5 14.5 4 0 7.6-1.6 10.2-4.2-1.5.4-3 .7-4.7.7-8 0-14.5-6.5-14.5-14.5 0-4.4 2-8.3 5-11 .5.1 1 .1 1.5.2z"
            fill={`url(#${partSunGradId})`}
          />
        )}
        <path
          d="M24 58h34a11 11 0 0 0 2-21.8A16 16 0 0 0 29 33a13 13 0 0 0-5 25z"
          fill="url(#pxCloud1)"
        />
      </svg>
    );
  }

  if (code >= 95) {
    return (
      <svg viewBox="0 0 80 80" className={dimClass} aria-hidden="true">
        <defs>
          <linearGradient id="pxStormCloud" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#CBD5E1" />
            <stop offset="100%" stopColor="#64748B" />
          </linearGradient>
        </defs>
        <path d="M22 49h36a11 11 0 0 0 2-21.8A16 16 0 0 0 29 24a13 13 0 0 0-7 25z" fill="url(#pxStormCloud)" />
        <polygon points="41,47 33,61 40,61 36,73 50,56 42,56" fill="#FACC15" />
      </svg>
    );
  }

  if (code >= 71 && code <= 77) {
    return (
      <svg viewBox="0 0 80 80" className={dimClass} aria-hidden="true">
        <path d="M22 49h36a11 11 0 0 0 2-21.8A16 16 0 0 0 29 24a13 13 0 0 0-7 25z" fill="#E2E8F0" />
        <circle cx="29" cy="60" r="2.6" fill="#FFFFFF" />
        <circle cx="40" cy="64" r="2.8" fill="#E0F2FE" />
        <circle cx="51" cy="59" r="2.6" fill="#FFFFFF" />
        <circle cx="34" cy="70" r="2" fill="#BAE6FD" />
        <circle cx="47" cy="71" r="2" fill="#FFFFFF" />
      </svg>
    );
  }

  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return (
      <svg viewBox="0 0 80 80" className={dimClass} aria-hidden="true">
        <defs>
          <linearGradient id="pxRainCloud" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#E2E8F0" />
            <stop offset="100%" stopColor="#94A3B8" />
          </linearGradient>
        </defs>
        <path d="M22 49h36a11 11 0 0 0 2-21.8A16 16 0 0 0 29 24a13 13 0 0 0-7 25z" fill="url(#pxRainCloud)" />
        <line x1="30" y1="54" x2="26" y2="66" stroke="#60A5FA" strokeWidth="3.2" strokeLinecap="round" />
        <line x1="41" y1="55" x2="37" y2="69" stroke="#93C5FD" strokeWidth="3.2" strokeLinecap="round" />
        <line x1="52" y1="54" x2="48" y2="66" stroke="#60A5FA" strokeWidth="3.2" strokeLinecap="round" />
      </svg>
    );
  }

  if (code >= 45 && code <= 48) {
    return (
      <svg viewBox="0 0 80 80" className={dimClass} aria-hidden="true">
        <path d="M22 43h36a10 10 0 0 0 2-19.8A15 15 0 0 0 29 20a12 12 0 0 0-7 23z" fill="#CBD5E1" />
        <line x1="20" y1="52" x2="60" y2="52" stroke="#E2E8F0" strokeWidth="3.5" strokeLinecap="round" />
        <line x1="25" y1="60" x2="55" y2="60" stroke="#CBD5E1" strokeWidth="3.5" strokeLinecap="round" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 80 80" className={dimClass} aria-hidden="true">
      <defs>
        <linearGradient id="pxCloudOnly" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#F8FAFC" />
          <stop offset="100%" stopColor="#CBD5E1" />
        </linearGradient>
      </defs>
      <path d="M20 56h39a12 12 0 0 0 2-23.8A17 17 0 0 0 28 28a14 14 0 0 0-8 28z" fill="url(#pxCloudOnly)" />
    </svg>
  );
};

function computeViewportMode(): ViewportLayoutMode {
  if (typeof window === 'undefined') return 'phone-portrait';
  const isPhoneLand = window.matchMedia('(orientation: landscape) and (max-height: 500px)').matches;
  if (isPhoneLand) return 'phone-landscape';
  const isTablet = window.matchMedia('(min-width: 768px) and (min-height: 501px)').matches;
  if (isTablet) return 'tablet';
  return 'phone-portrait';
}

function formatMidnightNextDayLabel(isoTime: string | undefined, fallbackDateStr: string): string {
  if (isoTime && /^\d{4}-\d{2}-\d{2}/.test(isoTime)) {
    const [, mm, dd] = isoTime.slice(0, 10).split('-');
    return `${Number(mm)}/${Number(dd)}`;
  }
  const [y, m, d] = fallbackDateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + 1);
  return `${dt.getMonth() + 1}/${dt.getDate()}`;
}

const SpecularGlassCard: React.FC<{
  className?: string;
  glassClass?: string;
  children: React.ReactNode;
}> = ({ className = '', children }) => (
  <div
    className={`relative overflow-hidden rounded-2xl bg-white/[0.12] backdrop-blur-2xl backdrop-saturate-180 border border-white/18 shadow-[0_8px_28px_rgba(0,0,0,0.12)] ${className}`}
  >
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 rounded-[inherit] bg-gradient-to-b from-white/[0.08] via-white/[0.01] to-transparent"
    />
    <div className="relative z-10 h-full">{children}</div>
  </div>
);

export const WeatherModal: React.FC<WeatherModalProps> = ({
  isOpen,
  onClose,
  targetDateStr,
  location,
  onUpdateLocation,
  language,
  offlineMode = false,
  onNavigateToDay,
}) => {
  const [weatherData, setWeatherData] = useState<DetailedWeatherData | null>(() =>
    getBestCachedWeatherForLocation(location)
  );
  const [isOfflineSnapshot, setIsOfflineSnapshot] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const weatherSearchHistory = useSearchHistory('weather');
  const [isSearchingCity, setIsSearchingCity] = useState(false);
  const [searchResults, setSearchResults] = useState<WeatherLocation[]>(POPULAR_CITIES.slice(0, 8));
  const [favoriteCities, setFavoriteCities] = useState<WeatherLocation[]>(() =>
    getFavoriteWeatherCities(language)
  );
  const [favHint, setFavHint] = useState<string | null>(null);
  const [tempUnit, setTempUnit] = useState<'C' | 'F'>(() => getSavedWeatherUnit());
  const [selectedHourIdx, setSelectedHourIdx] = useState<number>(0);
  const [expandedDayDate, setExpandedDayDate] = useState<string | null>(null);
  const [isHeaderCollapsed, setIsHeaderCollapsed] = useState(false);
  const [isGpsLocation, setIsGpsLocation] = useState(false);
  const [viewportMode, setViewportMode] = useState<ViewportLayoutMode>(() => computeViewportMode());
  const [isAppDark, setIsAppDark] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );
  const [isAppAmoled, setIsAppAmoled] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('amoled-mode') : false
  );

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const didAutoLocateOnOpenRef = useRef(false);
  const fetchSeqRef = useRef(0);

  // Responsive Viewport Mode Listener (Zero conflict between phone-landscape & tablet)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqPhoneLand = window.matchMedia('(orientation: landscape) and (max-height: 500px)');
    const mqTablet = window.matchMedia('(min-width: 768px) and (min-height: 501px)');
    const syncViewport = () => setViewportMode(computeViewportMode());
    syncViewport();
    mqPhoneLand.addEventListener('change', syncViewport);
    mqTablet.addEventListener('change', syncViewport);
    window.addEventListener('resize', syncViewport);
    return () => {
      mqPhoneLand.removeEventListener('change', syncViewport);
      mqTablet.removeEventListener('change', syncViewport);
      window.removeEventListener('resize', syncViewport);
    };
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const syncThemeFlags = () => {
      setIsAppDark(document.documentElement.classList.contains('dark'));
      setIsAppAmoled(document.documentElement.classList.contains('amoled-mode'));
    };
    syncThemeFlags();
    const observer = new MutationObserver(syncThemeFlags);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, [isOpen]);

  const ui = getExtraLabels(language);
  const localeCode = getLocaleCode(language);
  const isRtl = isRtlLanguage(language);
  const wCopy = useMemo(() => getWeatherModalCopy(language), [language]);

  const loadWeather = useCallback(
    (loc: WeatherLocation, forceRefresh = false) => {
      const seq = ++fetchSeqRef.current;
      const instantSnap = getBestCachedWeatherForLocation(loc);
      if (instantSnap) {
        setWeatherData(instantSnap);
      }
      setIsLoading(true);
      fetchWeatherWithFallback(loc, language, forceRefresh, offlineMode)
        .then(({ data, isOfflineSnapshot: offlineSnap }) => {
          if (seq !== fetchSeqRef.current) return;
          if (data) {
            setWeatherData(data);
            setIsOfflineSnapshot(offlineSnap);
            setSelectedHourIdx(0);
          }
        })
        .finally(() => {
          if (seq === fetchSeqRef.current) {
            setIsLoading(false);
          }
        });
    },
    [language, offlineMode]
  );

  const handleAutoLocate = useCallback(async () => {
    try {
      const detected = await detectCurrentLocation(language);
      setIsGpsLocation(true);
      onUpdateLocation(detected);
      window.dispatchEvent(new CustomEvent('location-updated', { detail: detected }));
      loadWeather(detected, true);
    } catch {
      // ignore geolocation failures cleanly
    }
  }, [language, onUpdateLocation, loadWeather]);

  useEffect(() => {
    if (!isOpen) {
      didAutoLocateOnOpenRef.current = false;
      setIsHeaderCollapsed(false);
      setIsSearchingCity(false);
      return;
    }
    setFavoriteCities(getFavoriteWeatherCities(language));
    setExpandedDayDate(null);
    loadWeather(location);
    if (!offlineMode && !didAutoLocateOnOpenRef.current) {
      didAutoLocateOnOpenRef.current = true;
      void handleAutoLocate();
    }
  }, [isOpen, location, language, loadWeather, offlineMode, handleAutoLocate]);

  useEffect(() => {
    if (!isSearchingCity) return;
    const timer = setTimeout(async () => {
      const res = await searchCities(searchQuery, language);
      setSearchResults(res);
    }, 200);
    return () => clearTimeout(timer);
  }, [searchQuery, isSearchingCity, language]);

  useSystemBackLayer(
    isOpen && isSearchingCity,
    () => setIsSearchingCity(false),
    BACK_PRIORITY.NESTED_MODAL,
    'weather-city-search'
  );

  const handleUnitChange = (unit: 'C' | 'F') => {
    setTempUnit(unit);
    saveWeatherUnit(unit);
  };

  const handleSelectCity = (city: WeatherLocation) => {
    const clean = searchQuery.trim();
    weatherSearchHistory.recordQuery(clean.length >= 2 ? clean : city.name);
    setIsGpsLocation(false);
    onUpdateLocation(city);
    window.dispatchEvent(new CustomEvent('location-updated', { detail: city }));
    setExpandedDayDate(null);
    setSelectedHourIdx(0);
    setIsSearchingCity(false);
    setSearchQuery('');
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  };

  const handleToggleFavorite = (city: WeatherLocation, e: React.MouseEvent) => {
    e.stopPropagation();
    const res = toggleFavoriteWeatherCity(city, language);
    setFavoriteCities(res.favorites);
    if (res.limitReached) {
      setFavHint(wCopy.favoritesLimitHint);
      window.setTimeout(() => setFavHint(null), 2000);
    }
  };

  const handleScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const y = e.currentTarget.scrollTop;
    const next = y > 80;
    if (next !== isHeaderCollapsed) {
      setIsHeaderCollapsed(next);
    }
  };

  // Dual Unit Formatters (°C <-> °F, km/h <-> mph, hPa <-> inHg)
  const fmtTemp = useCallback(
    (c: number) => {
      const safe = Number.isFinite(c) ? c : 0;
      if (tempUnit === 'F') return Math.round((safe * 9) / 5 + 32);
      return Math.round(safe);
    },
    [tempUnit]
  );

  const fmtWindSpeed = useCallback(
    (kmh: number) => {
      const safe = Number.isFinite(kmh) ? kmh : 0;
      if (tempUnit === 'F') {
        return { value: Math.round(safe * 0.621371), unit: 'mph' };
      }
      return { value: Math.round(safe), unit: 'km/h' };
    },
    [tempUnit]
  );

  const fmtPressure = useCallback(
    (hpa: number) => {
      const safe = Number.isFinite(hpa) ? hpa : 1013;
      if (tempUnit === 'F') {
        return { value: (safe * 0.02953).toFixed(2), unit: 'inHg' };
      }
      return { value: String(Math.round(safe)), unit: 'hPa' };
    },
    [tempUnit]
  );

  // Local clock string at target location
  const locationClockStr = useMemo(() => {
    const tz = weatherData?.timezone;
    try {
      return new Date().toLocaleTimeString(
        localeCode === 'fa-IR' || localeCode === 'ug-CN' ? 'en-GB' : localeCode,
        {
          ...(tz ? { timeZone: tz } : {}),
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }
      );
    } catch {
      return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
    }
  }, [weatherData?.timezone, localeCode, weatherData?.updatedAt]);

  const locationTodayStr = useMemo(() => {
    const tz = weatherData?.timezone;
    try {
      return new Date().toLocaleDateString('en-CA', {
        ...(tz ? { timeZone: tz } : {}),
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    } catch {
      return targetDateStr;
    }
  }, [weatherData?.timezone, targetDateStr, weatherData?.updatedAt]);

  // Single Source of Truth Normalized Meteorological State
  const normalizedData = useMemo(() => {
    if (!weatherData) return null;
    return normalizeDetailedWeatherData(weatherData, language, locationTodayStr);
  }, [weatherData, language, locationTodayStr]);

  // Normalized 10-Day Forecast (Index 0 "今天" strictly clamped with currentTemp)
  const tenDayForecast: DayWeatherSummary[] = useMemo(() => {
    if (!normalizedData?.daily?.length) return [];
    const idx = normalizedData.daily.findIndex((d) => d.date >= locationTodayStr);
    const startIdx = idx >= 0 ? idx : Math.max(0, normalizedData.daily.length - 10);
    const slice = normalizedData.daily.slice(startIdx, startIdx + 10);
    if (slice.length > 0) {
      const cur = normalizedData.current;
      slice[0] = {
        ...slice[0],
        weatherCode: cur.weatherCode,
        weatherText: cur.weatherText,
        weatherIcon: cur.weatherIcon,
        maxTemp: Math.max(slice[0].maxTemp, cur.temp),
        minTemp: Math.min(slice[0].minTemp, cur.temp),
      };
    }
    return slice;
  }, [normalizedData, locationTodayStr]);

  const { globalMin, globalMax } = useMemo(() => {
    if (!tenDayForecast.length) return { globalMin: 0, globalMax: 30 };
    const mins = tenDayForecast.map((d) => d.minTemp);
    const maxs = tenDayForecast.map((d) => d.maxTemp);
    if (normalizedData) {
      mins.push(normalizedData.current.temp);
      maxs.push(normalizedData.current.temp);
    }
    return {
      globalMin: Math.min(...mins),
      globalMax: Math.max(...maxs),
    };
  }, [tenDayForecast, normalizedData]);

  // Normalized 24-Hour Forecast (Index 0 "现在" strictly shares current normalized metrics)
  const hourlyList: HourlyWeather[] = useMemo(() => {
    if (!normalizedData) return [];
    const cur = normalizedData.current;
    if (normalizedData.hourly?.length) {
      const cloned = [...normalizedData.hourly];
      cloned[0] = {
        ...cloned[0],
        temp: cur.temp,
        feelsLike: cur.feelsLike,
        weatherCode: cur.weatherCode,
        weatherIcon: cur.weatherIcon,
        humidity: cur.humidity,
        windSpeed: cur.windSpeed,
        uvIndex: cur.uvIndex,
        isDay: cur.isDay ?? true,
      };
      return cloned;
    }
    const todaySum = tenDayForecast[0];
    const lo = todaySum?.minTemp ?? cur.temp - 4;
    const hi = todaySum?.maxTemp ?? cur.temp + 4;
    const nowH = new Date().getHours();
    return Array.from({ length: 12 }, (_, idx) => {
      const h = (nowH + idx * 2) % 24;
      const wave = Math.sin(((h - 8) / 24) * Math.PI * 2);
      const t = idx === 0 ? cur.temp : Math.round((hi + lo) / 2 + ((hi - lo) / 2) * wave);
      return {
        time: `${String(h).padStart(2, '0')}:00`,
        temp: t,
        feelsLike: idx === 0 ? cur.feelsLike : undefined,
        weatherCode: cur.weatherCode,
        weatherIcon: cur.weatherIcon,
        precipitationProbability: todaySum?.precipitationProbability ?? 0,
        humidity: idx === 0 ? cur.humidity : undefined,
        windSpeed: idx === 0 ? cur.windSpeed : undefined,
        isDay: idx === 0 ? cur.isDay ?? true : h >= 6 && h < 18,
      };
    });
  }, [normalizedData, tenDayForecast]);

  // Unified AI Natural-Language Insight Summary
  const pixelInsightText = useMemo(() => {
    if (!normalizedData) return '';
    const today = tenDayForecast[0];
    const cur = normalizedData.current;
    const trend = analyzeFutureWeatherTrend(locationTodayStr, language);
    const nextRainHour = hourlyList.find(
      (h) => h.precipitationProbability >= 45 || (h.precipitationMm ?? 0) > 0.1
    );
    const note = nextRainHour
      ? wCopy.rainAt(nextRainHour.time, nextRainHour.precipitationProbability)
      : wCopy.calmHum(cur.humidity);
    const rangeStr = today ? `${fmtTemp(today.minTemp)}°–${fmtTemp(today.maxTemp)}°` : '';
    return wCopy.insightFmt(cur.weatherText, rangeStr, note, trend.text);
  }, [normalizedData, tenDayForecast, hourlyList, locationTodayStr, language, fmtTemp, wCopy]);

  if (!isOpen) return null;

  const normCurrent = normalizedData?.current;
  const currentConditionCode = normCurrent?.weatherCode ?? 1;
  const isDayNow = normCurrent?.isDay ?? true;
  const bgStyles = getWeatherBackgroundClasses(currentConditionCode, isDayNow, isAppDark);
  const modalGradientClass = isAppAmoled
    ? 'from-black via-neutral-950 to-[#0B1220]'
    : bgStyles.bgGradient;
  const glassCardClass = bgStyles.cardBg;
  const todayForecast = tenDayForecast[0];

  // Hourly SVG Spline geometry (responsive viewBox)
  const hourStepW = 64;
  const splineW = hourStepW * Math.max(1, hourlyList.length);
  const splineH = 60;
  const hTemps = hourlyList.map((h) => h.temp);
  const hMin = hTemps.length ? Math.min(...hTemps) : 0;
  const hMax = hTemps.length ? Math.max(...hTemps) : 25;
  const hSpan = Math.max(4, hMax - hMin);
  const mapHourX = (i: number) => i * hourStepW + hourStepW / 2;
  const mapHourY = (t: number) => 14 + ((hMax - t) / hSpan) * (splineH - 26);

  const buildSmoothSpline = () => {
    if (hourlyList.length < 2) return '';
    let d = `M ${mapHourX(0)} ${mapHourY(hourlyList[0].temp)}`;
    for (let i = 0; i < hourlyList.length - 1; i++) {
      const x0 = mapHourX(i);
      const y0 = mapHourY(hourlyList[i].temp);
      const x1 = mapHourX(i + 1);
      const y1 = mapHourY(hourlyList[i + 1].temp);
      const cx = (x0 + x1) / 2;
      d += ` C ${cx} ${y0}, ${cx} ${y1}, ${x1} ${y1}`;
    }
    return d;
  };

  const splinePath = buildSmoothSpline();
  const splineArea =
    hourlyList.length >= 2
      ? `${splinePath} L ${mapHourX(hourlyList.length - 1)} ${splineH} L ${mapHourX(0)} ${splineH} Z`
      : '';

  const safeSelectedHourIdx = Math.min(selectedHourIdx, Math.max(0, hourlyList.length - 1));
  const activeHour = hourlyList[safeSelectedHourIdx] || hourlyList[0];

  const getWindCompassName = (deg: number) => {
    const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
    return wCopy.windDirs[idx];
  };

  const getWindScaleLabel = (kmh: number) => {
    if (kmh < 12) return wCopy.windLight;
    if (kmh < 28) return wCopy.windMod;
    return wCopy.windBreezy;
  };

  const getUvMeta = (uv: number) => {
    if (uv <= 2) return { label: wCopy.uvLevels.low[0], tip: wCopy.uvLevels.low[1], color: '#4ADE80' };
    if (uv <= 5) return { label: wCopy.uvLevels.mod[0], tip: wCopy.uvLevels.mod[1], color: '#FACC15' };
    if (uv <= 7) return { label: wCopy.uvLevels.high[0], tip: wCopy.uvLevels.high[1], color: '#FB923C' };
    return { label: wCopy.uvLevels.vhigh[0], tip: wCopy.uvLevels.vhigh[1], color: '#F87171' };
  };

  const getAqiMeta = (aqi: number) => {
    if (aqi <= 50) return { label: wCopy.aqiLevels.good[0], tip: wCopy.aqiLevels.good[1] };
    if (aqi <= 100) return { label: wCopy.aqiLevels.mod[0], tip: wCopy.aqiLevels.mod[1] };
    if (aqi <= 150) return { label: wCopy.aqiLevels.sens[0], tip: wCopy.aqiLevels.sens[1] };
    return { label: wCopy.aqiLevels.bad[0], tip: wCopy.aqiLevels.bad[1] };
  };

  const parseClockToMins = (hhmm: string) => {
    const [h, m] = (hhmm || '06:00').split(':').map(Number);
    return (Number.isFinite(h) ? h : 6) * 60 + (Number.isFinite(m) ? m : 0);
  };

  const formatDayLabel = (dateStr: string, idx: number) => {
    if (idx === 0) return wCopy.todayLabel;
    if (idx === 1) return wCopy.tomorrowLabel;
    const [y, m, d] = dateStr.split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, d || 1);
    return dt.toLocaleDateString(localeCode, { weekday: 'short' });
  };

  const uvVal = normCurrent?.uvIndex ?? 3;
  const uvMeta = getUvMeta(uvVal);
  const uvRatio = Math.min(1, Math.max(0, uvVal / 11));
  const uvAngleRad = Math.PI * (1 - uvRatio);
  const uvDotX = 60 + 44 * Math.cos(uvAngleRad);
  const uvDotY = 58 - 44 * Math.sin(uvAngleRad);

  const aqiVal = normCurrent?.aqi ?? 36;
  const aqiMeta = getAqiMeta(aqiVal);
  const aqiMarkerX = Math.min(154, Math.max(6, (aqiVal / 200) * 160));

  const sunriseMins = parseClockToMins(normCurrent?.sunrise || '06:00');
  const sunsetMins = parseClockToMins(normCurrent?.sunset || '18:30');
  const nowMins = parseClockToMins(locationClockStr);
  const daylightSpan = Math.max(60, sunsetMins - sunriseMins);
  const solarProgress = Math.min(1, Math.max(0, (nowMins - sunriseMins) / daylightSpan));
  const solarArcX = 12 + solarProgress * 116;
  const solarArcY = 54 - 40 * Math.sin(solarProgress * Math.PI);
  const daylightH = Math.floor(daylightSpan / 60);
  const daylightM = daylightSpan % 60;

  const pressureHpa = normCurrent?.pressure ?? 1013;
  const pressureFormatted = fmtPressure(pressureHpa);
  const pressureRatio = Math.min(1, Math.max(0, (pressureHpa - 970) / 80));
  const pressureRad = Math.PI * (1 - pressureRatio);
  const pressureDotX = 60 + 42 * Math.cos(pressureRad);
  const pressureDotY = 56 - 42 * Math.sin(pressureRad);

  const windFormatted = fmtWindSpeed(normCurrent?.windSpeed ?? 0);

  const myLocationBadgeText =
    language === 'zh-CN'
      ? '我的位置'
      : language === 'zh-TW'
      ? '我的位置'
      : language === 'ja'
      ? '現在地'
      : language === 'ko'
      ? '나의 위치'
      : 'My Location';

  // Reusable Section Renderers (Mounted ONCE per render without DOM duplication)
  const renderHeroSection = (compactLandscape: boolean) => {
    if (!normCurrent) return null;

    if (compactLandscape) {
      return (
        <div className="flex items-center justify-between gap-4 px-1 py-0.5">
          <div className="min-w-0 space-y-0.5">
            <button
              type="button"
              onClick={() => loadWeather(location, true)}
              disabled={isLoading}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-white/85 hover:text-white transition-colors cursor-pointer tabular-nums"
              title={ui.toolRefreshLive}
            >
              {isGpsLocation && <Navigation className="w-3 h-3 fill-current shrink-0" />}
              <span>
                {isGpsLocation ? myLocationBadgeText : `${wCopy.localLabel} ${locationClockStr}`}
              </span>
              {isOfflineSnapshot && (
                <span className="inline-flex items-center gap-1 text-amber-200/90 ms-1">
                  · <WifiOff className="w-3 h-3" />
                </span>
              )}
              <RefreshCw className={`w-3 h-3 ms-0.5 opacity-75 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
            <div>
              <button
                type="button"
                onClick={() => setIsSearchingCity((v) => !v)}
                className="text-[28px] leading-tight font-semibold tracking-tight text-white hover:text-white/90 transition-colors cursor-pointer truncate max-w-full text-start"
              >
                {location.name}
              </button>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="inline-flex items-start font-extralight text-[56px] tracking-tight tabular-nums leading-none">
              <span>{fmtTemp(normCurrent.temp)}</span>
              <span className="-mr-2">°</span>
            </div>
            <div className="text-start space-y-0.5">
              <div className="flex items-center gap-1.5 text-sm font-medium text-white">
                <PixelWeatherIllustration code={normCurrent.weatherCode} isDay={isDayNow} size="sm" />
                <span>{normCurrent.weatherText}</span>
              </div>
              <div className="text-[12px] font-medium text-white/80 tabular-nums">
                {todayForecast && (
                  <span>
                    {wCopy.highShort} {fmtTemp(todayForecast.maxTemp)}° / {wCopy.lowShort}{' '}
                    {fmtTemp(todayForecast.minTemp)}°
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col items-center text-center pt-1 pb-2 space-y-1">
        {/* Single 12px Location Badge */}
        <button
          type="button"
          onClick={() => loadWeather(location, true)}
          disabled={isLoading}
          className="inline-flex items-center gap-1 text-[12px] font-semibold tracking-wide text-white/85 hover:text-white transition-colors cursor-pointer tabular-nums"
          title={ui.toolRefreshLive}
        >
          {isGpsLocation && <Navigation className="w-3 h-3 fill-current shrink-0" />}
          <span>
            {isGpsLocation ? myLocationBadgeText : `${wCopy.localLabel} ${locationClockStr}`}
          </span>
          {isOfflineSnapshot && (
            <span className="inline-flex items-center gap-1 text-amber-200/90 ms-1">
              · <WifiOff className="w-3 h-3" /> {wCopy.offlineSnapshot}
            </span>
          )}
          <RefreshCw className={`w-3 h-3 ms-0.5 opacity-75 ${isLoading ? 'animate-spin' : ''}`} />
        </button>

        {/* 30px City Name */}
        <button
          type="button"
          onClick={() => setIsSearchingCity((v) => !v)}
          className="text-[30px] leading-tight font-medium tracking-tight text-white hover:text-white/90 transition-colors cursor-pointer truncate max-w-full px-4"
          title={ui.weatherSearchPlaceholder}
        >
          {location.name}
        </button>

        {/* 76px Ultralight Temperature */}
        <div className="py-0.5 flex flex-col items-center">
          <div className="inline-flex items-start justify-center font-extralight text-[76px] tracking-tighter tabular-nums leading-none drop-shadow-sm select-text">
            <span>{fmtTemp(normCurrent.temp)}</span>
            <span className="-mr-3">°</span>
          </div>

          <div className="mt-1.5 flex items-center justify-center gap-1.5 text-[16px] font-medium text-white/95">
            <PixelWeatherIllustration code={normCurrent.weatherCode} isDay={isDayNow} size="sm" />
            <span>{normCurrent.weatherText}</span>
          </div>

          <div className="mt-0.5 text-[13px] font-medium text-white/85 tabular-nums flex flex-wrap items-center justify-center gap-x-2">
            {todayForecast && (
              <span>
                {wCopy.highShort} {fmtTemp(todayForecast.maxTemp)}° / {wCopy.lowShort}{' '}
                {fmtTemp(todayForecast.minTemp)}°
              </span>
            )}
            <span className="opacity-50" aria-hidden="true">·</span>
            <span>
              {ui.weatherFeelsLike} {fmtTemp(normCurrent.feelsLike)}°
            </span>
          </div>
        </div>
      </div>
    );
  };

  const renderAiSummaryCard = () => {
    if (!pixelInsightText) return null;
    return (
      <SpecularGlassCard glassClass={glassCardClass} className="rounded-2xl px-3.5 py-2.5">
        <div className="flex items-start gap-2.5">
          <div className="w-6 h-6 rounded-lg bg-white/15 flex items-center justify-center shrink-0 mt-0.5">
            <Sparkles className="w-3.5 h-3.5 text-amber-200" />
          </div>
          <p className="text-xs sm:text-[13px] text-white/95 leading-relaxed font-medium">
            {pixelInsightText}
          </p>
        </div>
      </SpecularGlassCard>
    );
  };

  const renderHourlyForecastCard = () => (
    <SpecularGlassCard glassClass={glassCardClass} className="p-3.5 sm:p-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs sm:text-sm font-bold text-white/95 tracking-tight">
            {wCopy.hourlyTitle}
          </span>
          {activeHour && (
            <div className="text-[11px] sm:text-xs font-mono tabular-nums text-white/90 flex items-center gap-2">
              <span>{safeSelectedHourIdx === 0 ? wCopy.nowLabel : activeHour.time}</span>
              <span aria-hidden="true" className="text-white/40">·</span>
              <span className="font-bold text-white">
                {fmtTemp(activeHour.temp)}°{tempUnit}
              </span>
              {typeof activeHour.humidity === 'number' && (
                <>
                  <span aria-hidden="true" className="text-white/40">·</span>
                  <span>
                    {wCopy.rhShort} {activeHour.humidity}%
                  </span>
                </>
              )}
              {activeHour.precipitationProbability > 0 && (
                <>
                  <span aria-hidden="true" className="text-white/40">·</span>
                  <span className="text-sky-200 inline-flex items-center gap-0.5 tabular-nums">
                    <Droplets className="w-3 h-3" />
                    {activeHour.precipitationProbability}%
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {/* Horizontal Scroll Container with Right Edge Fade Mask */}
        <div
          className="overflow-x-auto pb-1 scrollbar-none"
          style={{
            WebkitMaskImage: isRtl
              ? 'linear-gradient(to left, #000 88%, transparent 100%)'
              : 'linear-gradient(to right, #000 88%, transparent 100%)',
            maskImage: isRtl
              ? 'linear-gradient(to left, #000 88%, transparent 100%)'
              : 'linear-gradient(to right, #000 88%, transparent 100%)',
          }}
        >
          <div className="relative inline-block min-w-max pe-4">
            {/* Responsive Temperature Spline with Glowing Active Node + Vertical Dashed Indicator */}
            {hourlyList.length >= 2 && (
              <svg
                viewBox={`0 0 ${splineW} ${splineH}`}
                preserveAspectRatio="none"
                className="w-full h-14 overflow-visible block"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="pxHourArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#FDE047" stopOpacity="0.30" />
                    <stop offset="100%" stopColor="#FDE047" stopOpacity="0.0" />
                  </linearGradient>
                  <radialGradient id="pxHourGlow" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.85" />
                    <stop offset="55%" stopColor="#FDE047" stopOpacity="0.45" />
                    <stop offset="100%" stopColor="#FDE047" stopOpacity="0" />
                  </radialGradient>
                </defs>
                <path d={splineArea} fill="url(#pxHourArea)" />
                <path
                  d={splinePath}
                  fill="none"
                  stroke="#FDE047"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />

                {/* Vertical Dashed Indicator at Active Hour */}
                {activeHour && (
                  <line
                    x1={mapHourX(safeSelectedHourIdx)}
                    y1={mapHourY(activeHour.temp)}
                    x2={mapHourX(safeSelectedHourIdx)}
                    y2={splineH}
                    stroke="rgba(255,255,255,0.65)"
                    strokeWidth="1.2"
                    strokeDasharray="2.5 2.5"
                  />
                )}

                {hourlyList.map((h, i) => {
                  const isSel = i === safeSelectedHourIdx;
                  const cx = mapHourX(i);
                  const cy = mapHourY(h.temp);
                  return (
                    <g key={`pt-${h.time}-${i}`}>
                      {isSel && <circle cx={cx} cy={cy} r={10} fill="url(#pxHourGlow)" />}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={isSel ? 4.5 : 2.3}
                        fill={isSel ? '#FFFFFF' : '#FDE047'}
                        stroke={isSel ? '#F59E0B' : 'none'}
                        strokeWidth={isSel ? 1.8 : 0}
                      />
                    </g>
                  );
                })}
              </svg>
            )}

            {/* Interactive Hourly Columns */}
            <div className="flex">
              {hourlyList.map((h, i) => {
                const isSel = i === safeSelectedHourIdx;
                const isMidnightCrossover = i > 0 && h.time === '00:00';
                const midnightDateLabel = isMidnightCrossover
                  ? formatMidnightNextDayLabel(h.isoTime, locationTodayStr)
                  : null;

                return (
                  <button
                    key={`col-${h.time}-${i}`}
                    type="button"
                    onClick={() => setSelectedHourIdx(i)}
                    className={`w-16 shrink-0 py-2 rounded-2xl flex flex-col items-center justify-between gap-1 transition-all cursor-pointer ${
                      isSel
                        ? 'bg-white/[0.18] ring-1 ring-white/30'
                        : 'hover:bg-white/[0.09]'
                    }`}
                  >
                    <span className="text-xs font-bold font-mono tabular-nums">
                      {fmtTemp(h.temp)}°
                    </span>
                    <PixelWeatherIllustration
                      code={h.weatherCode}
                      isDay={h.isDay ?? true}
                      size="sm"
                    />
                    <span className="text-[10px] font-mono tabular-nums text-sky-200 min-h-[14px] inline-flex items-center gap-0.5">
                      {h.precipitationProbability >= 10 ? (
                        <>
                          <Droplets className="w-2.5 h-2.5" />
                          {h.precipitationProbability}%
                        </>
                      ) : (
                        ''
                      )}
                    </span>
                    <div className="flex flex-col items-center leading-tight">
                      {midnightDateLabel && (
                        <span className="text-[9.5px] font-semibold font-mono tabular-nums text-sky-200">
                          {midnightDateLabel}
                        </span>
                      )}
                      <span
                        className={`text-[11px] font-mono tabular-nums ${
                          isSel ? 'font-bold text-white' : 'text-white/75'
                        }`}
                      >
                        {i === 0 ? wCopy.nowLabel : h.time}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </SpecularGlassCard>
  );

  const renderTenDayForecastCard = () => (
    <SpecularGlassCard glassClass={glassCardClass} className="p-3.5 sm:p-5">
      <div className="space-y-2">
        <div className="flex items-center justify-between pb-1">
          <span className="text-xs sm:text-sm font-bold text-white/95 tracking-tight">
            {wCopy.tenDayTitle}
          </span>
          <span className="text-[11px] text-white/65">{wCopy.tapDetails}</span>
        </div>

        <div className="divide-y divide-white/10">
          {tenDayForecast.map((day, idx) => {
            const isExpanded = expandedDayDate === day.date;
            const span = Math.max(1, globalMax - globalMin);
            const minPct = ((day.minTemp - globalMin) / span) * 100;
            const maxPct = ((day.maxTemp - globalMin) / span) * 100;
            const barStartX = Math.max(0, Math.min(92, minPct));
            const barW = Math.max(8, Math.min(100 - barStartX, maxPct - minPct));
            const curTempPct =
              idx === 0 && normCurrent
                ? Math.max(4, Math.min(96, ((normCurrent.temp - globalMin) / span) * 100))
                : null;
            const dayWind = typeof day.windSpeedMax === 'number' ? fmtWindSpeed(day.windSpeedMax) : null;

            return (
              <div key={day.date} className="py-1.5">
                <button
                  type="button"
                  onClick={() => setExpandedDayDate(isExpanded ? null : day.date)}
                  className="w-full py-1.5 px-1.5 -mx-1.5 rounded-xl hover:bg-white/10 transition-colors flex items-center gap-2 text-xs cursor-pointer"
                >
                  <div className="w-14 sm:w-20 text-start shrink-0">
                    <div className="font-bold text-white leading-tight truncate">
                      {formatDayLabel(day.date, idx)}
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-white/65">
                      {day.date.slice(5)}
                    </div>
                  </div>

                  <div className="w-11 flex items-center gap-1 shrink-0">
                    <PixelWeatherIllustration
                      code={day.weatherCode}
                      isDay={idx === 0 ? isDayNow : true}
                      size="sm"
                    />
                    {day.precipitationProbability >= 15 && (
                      <span className="text-[10px] font-mono font-semibold text-sky-200 tabular-nums">
                        {day.precipitationProbability}%
                      </span>
                    )}
                  </div>

                  <span className="w-8 text-end font-mono font-semibold text-white/80 tabular-nums shrink-0">
                    {fmtTemp(day.minTemp)}°
                  </span>

                  {/* Gradient Thermal Bar (No redundant chevron on rows) */}
                  <svg viewBox="0 0 100 8" className="flex-1 h-2 min-w-[44px]" aria-hidden="true">
                    <defs>
                      <linearGradient id={`pxRange_${idx}`} x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="#38BDF8" />
                        <stop offset="50%" stopColor="#FACC15" />
                        <stop offset="100%" stopColor="#F97316" />
                      </linearGradient>
                    </defs>
                    <rect x="0" y="1" width="100" height="6" rx="3" fill="rgba(255,255,255,0.14)" />
                    <rect
                      x={barStartX}
                      y="1"
                      width={barW}
                      height="6"
                      rx="3"
                      fill={`url(#pxRange_${idx})`}
                    />
                    {curTempPct !== null && (
                      <circle
                        cx={curTempPct}
                        cy="4"
                        r="3.4"
                        fill="#FFFFFF"
                        stroke="#0F172A"
                        strokeWidth="1.2"
                      />
                    )}
                  </svg>

                  <span className="w-8 text-start font-mono font-bold text-white tabular-nums shrink-0">
                    {fmtTemp(day.maxTemp)}°
                  </span>
                </button>

                {/* Mutually Exclusive Single-Open Accordion Drawer */}
                {isExpanded && (
                  <div className="mt-1.5 mb-1 p-3 rounded-2xl bg-white/[0.10] border border-white/12 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-white/95">
                      <span className="font-bold tabular-nums">
                        {day.weatherText} · {fmtTemp(day.minTemp)}°~{fmtTemp(day.maxTemp)}°{tempUnit}
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-white/75">
                        {wCopy.precipLabel} {day.precipitationProbability}%
                        {typeof day.precipitationSum === 'number' && day.precipitationSum > 0
                          ? ` (${day.precipitationSum} mm)`
                          : ''}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums text-white/80">
                      <div>UV: {day.uvIndex ?? '--'}</div>
                      <div>
                        {wCopy.maxWindLabel}: {dayWind ? `${dayWind.value} ${dayWind.unit}` : '--'}
                      </div>
                      <div className="text-end">
                        {day.sunrise || '--'} / {day.sunset || '--'}
                      </div>
                    </div>

                    {onNavigateToDay && (
                      <div className="flex items-center gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            const [y, m, d] = day.date.split('-').map(Number);
                            onNavigateToDay(new Date(y, (m || 1) - 1, d || 1));
                          }}
                          className="flex-1 py-1.5 px-2.5 rounded-xl bg-white/15 hover:bg-white/25 font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                        >
                          <Calendar className="w-3.5 h-3.5" />
                          <span>{wCopy.viewDayBtn}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </SpecularGlassCard>
  );

  const renderBentoMetricsSection = () => {
    if (!normCurrent) return null;
    const isTabletGrid = viewportMode === 'tablet';
    const gridColsClass = isTabletGrid
      ? 'grid grid-cols-2 xl:grid-cols-3 gap-3 items-stretch'
      : 'grid grid-cols-2 gap-3 items-stretch';
    const aqiSpanClass = isTabletGrid ? 'col-span-2 xl:col-span-3' : 'col-span-2';
    const tileMinH = viewportMode === 'phone-portrait' ? 'min-h-[148px]' : 'h-full';

    return (
      <div className={gridColsClass}>
        {/* Bento 1: US AQI - Always Full Width */}
        <SpecularGlassCard glassClass={glassCardClass} className={`${aqiSpanClass} p-4`}>
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-white/85">{wCopy.aqiTitle}</span>
              <span className="text-[11px] font-mono tabular-nums text-white/75">
                PM2.5: {normCurrent.pm25 ?? '--'} · PM10: {normCurrent.pm10 ?? '--'} μg/m³
              </span>
            </div>

            <div className="flex items-baseline gap-2.5">
              <span className="text-3xl font-black font-mono tabular-nums">{aqiVal}</span>
              <span className="text-sm font-bold text-emerald-300">{aqiMeta.label}</span>
              <span className="text-xs text-white/75 truncate">{aqiMeta.tip}</span>
            </div>

            <svg viewBox="0 0 160 12" className="w-full h-3 block" aria-hidden="true">
              <defs>
                <linearGradient id="pxAqiGrad" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#4ADE80" />
                  <stop offset="35%" stopColor="#FACC15" />
                  <stop offset="65%" stopColor="#FB923C" />
                  <stop offset="100%" stopColor="#EF4444" />
                </linearGradient>
              </defs>
              <rect x="0" y="3" width="160" height="6" rx="3" fill="url(#pxAqiGrad)" />
              <circle cx={aqiMarkerX} cy="6" r="5" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.5" />
            </svg>
          </div>
        </SpecularGlassCard>

        {/* Bento 2: UV Index Arc */}
        <SpecularGlassCard glassClass={glassCardClass} className={`${tileMinH} p-3.5 sm:p-4`}>
          <div className="h-full flex flex-col justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white/85">
              <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="truncate">{wCopy.uvTitle}</span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-2xl sm:text-3xl font-black font-mono tabular-nums">{uvVal}</div>
                <div className="text-xs font-bold text-amber-200 truncate">{uvMeta.label}</div>
              </div>
              <svg viewBox="0 0 120 68" className="w-20 sm:w-24 h-12 sm:h-14 shrink-0" aria-hidden="true">
                <defs>
                  <linearGradient id="pxUvGrad" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#4ADE80" />
                    <stop offset="50%" stopColor="#FACC15" />
                    <stop offset="100%" stopColor="#F87171" />
                  </linearGradient>
                </defs>
                <path
                  d="M 16 58 A 44 44 0 0 1 104 58"
                  fill="none"
                  stroke="url(#pxUvGrad)"
                  strokeWidth="7"
                  strokeLinecap="round"
                />
                <circle cx={uvDotX} cy={uvDotY} r="5.5" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1.5" />
              </svg>
            </div>

            <p className="text-[11px] text-white/75 leading-snug">{uvMeta.tip}</p>
          </div>
        </SpecularGlassCard>

        {/* Bento 3: Wind Compass (Dual-Unit Synced km/h <-> mph) */}
        <SpecularGlassCard glassClass={glassCardClass} className={`${tileMinH} p-3.5 sm:p-4`}>
          <div className="h-full flex flex-col justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white/85">
              <Wind className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
              <span className="truncate">{ui.weatherWind}</span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xl sm:text-2xl font-black font-mono tabular-nums">
                  {windFormatted.value}
                  <span className="text-[11px] font-semibold ms-1 text-white/75">
                    {windFormatted.unit}
                  </span>
                </div>
                <div className="text-xs font-bold text-cyan-200 truncate">
                  {getWindCompassName(normCurrent.windDirection)}
                </div>
              </div>

              <svg viewBox="0 0 80 80" className="w-14 h-14 sm:w-16 sm:h-16 shrink-0" aria-hidden="true">
                <circle
                  cx="40"
                  cy="40"
                  r="32"
                  fill="rgba(255,255,255,0.06)"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth="1.5"
                />
                <text x="40" y="16" textAnchor="middle" className="fill-white/75 text-[8px] font-bold">
                  N
                </text>
                <text x="66" y="43" textAnchor="middle" className="fill-white/60 text-[8px] font-bold">
                  E
                </text>
                <text x="40" y="70" textAnchor="middle" className="fill-white/60 text-[8px] font-bold">
                  S
                </text>
                <text x="14" y="43" textAnchor="middle" className="fill-white/60 text-[8px] font-bold">
                  W
                </text>
                <g transform={`rotate(${normCurrent.windDirection} 40 40)`}>
                  <line
                    x1="40"
                    y1="54"
                    x2="40"
                    y2="24"
                    stroke="#67E8F9"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                  <polygon points="40,18 35.5,27 44.5,27" fill="#FFFFFF" />
                </g>
              </svg>
            </div>

            <p className="text-[11px] text-white/75 leading-snug">
              {getWindScaleLabel(normCurrent.windSpeed)}
            </p>
          </div>
        </SpecularGlassCard>

        {/* Bento 4: Sunrise & Sunset Solar Arc */}
        <SpecularGlassCard glassClass={glassCardClass} className={`${tileMinH} p-3.5 sm:p-4`}>
          <div className="h-full flex flex-col justify-between gap-2">
            <div className="flex items-center justify-between gap-1 text-xs font-bold text-white/85">
              <span className="flex items-center gap-1.5 min-w-0">
                <Sunrise className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span className="truncate">{wCopy.sunPathTitle}</span>
              </span>
              <span className="text-[10px] font-mono tabular-nums text-white/65 shrink-0">
                {daylightH}h {daylightM}m
              </span>
            </div>

            <svg viewBox="0 0 140 62" className="w-full h-13 sm:h-14" aria-hidden="true">
              <line
                x1="8"
                y1="54"
                x2="132"
                y2="54"
                stroke="rgba(255,255,255,0.2)"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
              <path
                d="M 12 54 Q 70 -26 128 54"
                fill="none"
                stroke="rgba(253,224,71,0.45)"
                strokeWidth="2.5"
              />
              <circle cx={solarArcX} cy={solarArcY} r="5.5" fill="#FDE047" stroke="#FFFFFF" strokeWidth="1.5" />
            </svg>

            <div className="flex items-center justify-between text-[11px] sm:text-xs font-mono tabular-nums">
              <span className="flex items-center gap-1">
                <Sunrise className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                {normCurrent.sunrise}
              </span>
              <span className="flex items-center gap-1">
                <Sunset className="w-3.5 h-3.5 text-orange-300 shrink-0" />
                {normCurrent.sunset}
              </span>
            </div>
          </div>
        </SpecularGlassCard>

        {/* Bento 5: Humidity & Dew Point */}
        <SpecularGlassCard glassClass={glassCardClass} className={`${tileMinH} p-3.5 sm:p-4`}>
          <div className="h-full flex flex-col justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white/85">
              <Droplets className="w-3.5 h-3.5 text-sky-300 shrink-0" />
              <span className="truncate">{ui.weatherHumidity}</span>
            </div>

            <div className="flex items-baseline justify-between gap-1.5">
              <div className="text-2xl sm:text-3xl font-black font-mono tabular-nums">
                {normCurrent.humidity}%
              </div>
              <span className="text-[11px] font-mono tabular-nums text-sky-200 truncate">
                {wCopy.dewLabel} {fmtTemp(normCurrent.dewPoint ?? normCurrent.temp - 4)}°
              </span>
            </div>

            <svg viewBox="0 0 120 8" className="w-full h-2" aria-hidden="true">
              <rect x="0" y="1" width="120" height="6" rx="3" fill="rgba(255,255,255,0.14)" />
              <rect
                x="0"
                y="1"
                width={Math.max(8, (normCurrent.humidity / 100) * 120)}
                height="6"
                rx="3"
                fill="#38BDF8"
              />
            </svg>

            <p className="text-[11px] text-white/75 leading-snug">
              {normCurrent.humidity < 40
                ? wCopy.humDry
                : normCurrent.humidity <= 70
                ? wCopy.humComf
                : wCopy.humHumid}
            </p>
          </div>
        </SpecularGlassCard>

        {/* Bento 6: Atmospheric Pressure Gauge (Dual-Unit Synced hPa <-> inHg) */}
        <SpecularGlassCard glassClass={glassCardClass} className={`${tileMinH} p-3.5 sm:p-4`}>
          <div className="h-full flex flex-col justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white/85">
              <Gauge className="w-3.5 h-3.5 text-indigo-200 shrink-0" />
              <span className="truncate">{wCopy.pressureTitle}</span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xl sm:text-2xl font-black font-mono tabular-nums">
                  {pressureFormatted.value}
                </div>
                <div className="text-[11px] font-mono text-white/70">{pressureFormatted.unit}</div>
              </div>
              <svg viewBox="0 0 120 66" className="w-20 sm:w-24 h-12 sm:h-13 shrink-0" aria-hidden="true">
                <path
                  d="M 18 56 A 42 42 0 0 1 102 56"
                  fill="none"
                  stroke="rgba(255,255,255,0.22)"
                  strokeWidth="7"
                  strokeLinecap="round"
                />
                <circle
                  cx={pressureDotX}
                  cy={pressureDotY}
                  r="5.5"
                  fill="#A5B4FC"
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
              </svg>
            </div>

            <p className="text-[11px] text-white/75 leading-snug">
              {pressureHpa >= 1018
                ? wCopy.pressHigh
                : pressureHpa <= 1005
                ? wCopy.pressLow
                : wCopy.pressNorm}
            </p>
          </div>
        </SpecularGlassCard>

        {/* Bento 7: Visibility & Feels Like */}
        <SpecularGlassCard glassClass={glassCardClass} className={`${tileMinH} p-3.5 sm:p-4`}>
          <div className="h-full flex flex-col justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-bold text-white/85">
              <Eye className="w-3.5 h-3.5 text-teal-200 shrink-0" />
              <span className="truncate">{wCopy.visibilityTitle}</span>
            </div>

            <div className="flex items-baseline justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xl sm:text-2xl font-black font-mono tabular-nums">
                  {normCurrent.visibility}
                  <span className="text-[11px] font-semibold ms-1 text-white/75">km</span>
                </div>
                <div className="text-[11px] text-teal-200 font-semibold truncate">
                  {normCurrent.visibility >= 12
                    ? wCopy.visClear
                    : normCurrent.visibility >= 5
                    ? wCopy.visGood
                    : wCopy.visLow}
                </div>
              </div>

              <div className="text-end shrink-0">
                <div className="flex items-center justify-end gap-0.5 text-[11px] text-white/70">
                  <Thermometer className="w-3 h-3" />
                  <span>{ui.weatherFeelsLike}</span>
                </div>
                <div className="text-base sm:text-lg font-black font-mono tabular-nums">
                  {fmtTemp(normCurrent.feelsLike)}°{tempUnit}
                </div>
              </div>
            </div>

            <p className="text-[11px] text-white/75 leading-snug">
              {Math.abs(normCurrent.feelsLike - normCurrent.temp) <= 1
                ? wCopy.feelSame
                : normCurrent.feelsLike < normCurrent.temp
                ? wCopy.feelCool
                : wCopy.feelWarm}
            </p>
          </div>
        </SpecularGlassCard>
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 select-none animate-modal-backdrop font-sans"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        dir={isRtl ? 'rtl' : 'ltr'}
        role="dialog"
        aria-modal="true"
        aria-label={`${location.name} ${ui.weatherBtnTooltip}`}
        className={`econ-modal-cq relative w-full h-[100dvh] rounded-none border-0 flex flex-col bg-gradient-to-b ${modalGradientClass} text-white overflow-hidden animate-modal-sheet pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]`}
      >
        {/* Dynamic Sky Atmospheric Backdrop (Zero big yellow moon sticker) */}
        <svg
          viewBox="0 0 800 320"
          className="pointer-events-none absolute top-0 inset-x-0 w-full h-72 opacity-40"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <radialGradient id="pxSkyDepth" cx="50%" cy="10%" r="70%">
              <stop
                offset="0%"
                stopColor={isDayNow ? '#BAE6FD' : '#3B82F6'}
                stopOpacity={isDayNow ? '0.32' : '0.26'}
              />
              <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
            </radialGradient>
          </defs>
          <rect x="0" y="0" width="800" height="320" fill="url(#pxSkyDepth)" />
          {!isDayNow && currentConditionCode <= 2 && (
            <g fill="#FFFFFF" opacity="0.62">
              <circle cx="95" cy="48" r="1.4" />
              <circle cx="190" cy="78" r="1" />
              <circle cx="310" cy="36" r="1.6" />
              <circle cx="480" cy="64" r="1.2" />
              <circle cx="670" cy="42" r="1.5" />
              <circle cx="745" cy="96" r="1.1" />
              <circle cx="140" cy="112" r="1" />
              <circle cx="560" cy="92" r="1.2" />
            </g>
          )}
        </svg>

        {/* Sticky Collapsing Liquid Glass Top Header Bar */}
        <div
          className={`relative z-30 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] py-2.5 phone-land:py-1.5 flex items-center justify-between gap-2 shrink-0 transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
            isHeaderCollapsed
              ? 'bg-black/30 backdrop-blur-2xl backdrop-saturate-180 border-b border-white/15 shadow-sm'
              : 'bg-transparent border-b border-transparent'
          }`}
        >
          {/* Fixed Left Controls */}
          <div className="flex items-center gap-1.5 shrink-0 min-w-0">
            <button
              type="button"
              onClick={() => setIsSearchingCity((v) => !v)}
              className="min-h-[40px] min-w-[40px] px-2.5 rounded-full bg-white/[0.12] hover:bg-white/[0.20] border border-white/15 border-t-white/25 active:scale-[0.98] flex items-center justify-center gap-1.5 transition-all cursor-pointer shrink-0"
              aria-label={wCopy.searchToggleLabel}
              title={ui.weatherSearchPlaceholder}
            >
              <Search className="w-4 h-4 text-white/90" strokeWidth={1.75} />
              <span className="hidden sm:inline text-xs font-semibold truncate max-w-[110px]">
                {location.name}
              </span>
            </button>
          </div>

          {/* Center Sticky Collapsing Title (> 80px scrollTop) */}
          <div
            className={`flex-1 min-w-0 flex justify-center transition-all duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
              isHeaderCollapsed && normCurrent
                ? 'opacity-100 translate-y-0'
                : 'opacity-0 -translate-y-1 pointer-events-none'
            }`}
          >
            {normCurrent && (
              <div className="px-3.5 py-1 rounded-full bg-white/[0.12] border border-white/18 backdrop-blur-xl text-xs sm:text-sm font-medium tabular-nums truncate max-w-full">
                {location.name} · {fmtTemp(normCurrent.temp)}° {normCurrent.weatherText}
              </div>
            )}
          </div>

          {/* Fixed Right Controls: Animated `[°C | °F]` Segmented Capsule + `X` Close */}
          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Temperature Unit"
              className="relative inline-grid grid-cols-2 p-0.5 rounded-full bg-white/[0.14] border border-white/18 backdrop-blur-xl"
            >
              <span
                aria-hidden="true"
                className={`pointer-events-none absolute top-0.5 bottom-0.5 w-[calc(50%-2px)] rounded-full bg-white shadow-xs transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] ${
                  tempUnit === 'F' ? 'translate-x-[calc(100%+2px)] rtl:-translate-x-[calc(100%+2px)]' : 'translate-x-0.5 rtl:-translate-x-0.5'
                }`}
              />
              {(['C', 'F'] as const).map((unit) => {
                const active = tempUnit === unit;
                return (
                  <button
                    key={unit}
                    type="button"
                    onClick={() => handleUnitChange(unit)}
                    aria-pressed={active}
                    className={`relative z-10 min-h-[34px] px-3 rounded-full text-xs font-bold tabular-nums transition-colors duration-200 cursor-pointer ${
                      active ? 'text-slate-900' : 'text-white/85 hover:text-white'
                    }`}
                  >
                    °{unit}
                  </button>
                );
              })}
            </div>

            <CircleCloseButton
              tone="overlay"
              dataBack={!isSearchingCity}
              onClick={onClose}
              ariaLabel="关闭"
              title="关闭"
            />
          </div>
        </div>

        {/* Collapsible City Search + Saved Favorite Cities Overlay */}
        {isSearchingCity && (
          <div className="relative z-30 pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] py-3 bg-neutral-950/85 backdrop-blur-2xl border-y border-white/15 space-y-3 shrink-0 max-h-[65dvh] overflow-y-auto">
            <div className="max-w-6xl mx-auto space-y-3">
              <div className="flex items-center gap-2">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const clean = searchQuery.trim();
                    if (clean.length >= 2) weatherSearchHistory.recordQuery(clean);
                  }}
                  className="flex-1 flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-white/12 border border-white/15 focus-within:border-white/50"
                >
                  <Search className="w-4 h-4 text-white/70 shrink-0" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onBlur={() => {
                      const clean = searchQuery.trim();
                      if (clean.length >= 2) weatherSearchHistory.recordQuery(clean);
                    }}
                    placeholder={ui.weatherSearchPlaceholder}
                    autoFocus
                    className="flex-1 bg-transparent text-base sm:text-sm text-white placeholder-white/55 focus:outline-none min-w-0"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </form>

                <CircleCloseButton
                  tone="overlay"
                  dataBack={isSearchingCity}
                  onClick={() => setIsSearchingCity(false)}
                  ariaLabel="关闭"
                  title="关闭"
                />
              </div>

              {/* Favorite Cities Quick-Switch Bar (3-5 Saved Cities) */}
              {favoriteCities.length > 0 && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-white/70">
                    <span>{wCopy.favoritesTitle}</span>
                    {favHint && <span className="text-amber-300">{favHint}</span>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {favoriteCities.map((fav) => {
                      const active = isSameWeatherLocation(fav, location);
                      return (
                        <div
                          key={`fav-${fav.name}-${fav.latitude}`}
                          className={`inline-flex items-center gap-1 rounded-full border transition-all ${
                            active
                              ? 'bg-white text-slate-900 border-white font-bold shadow-xs'
                              : 'bg-white/10 hover:bg-white/18 text-white border-white/15'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleSelectCity(fav)}
                            className="ps-3 pe-1 py-1.5 text-xs cursor-pointer"
                          >
                            {fav.name}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleToggleFavorite(fav, e)}
                            aria-label={`Remove ${fav.name}`}
                            className="pe-2 ps-0.5 py-1.5 opacity-75 hover:opacity-100 cursor-pointer"
                          >
                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <SearchHistoryBar
                history={weatherSearchHistory.history}
                language={language}
                onSelectQuery={(q) => {
                  setSearchQuery(q);
                  weatherSearchHistory.recordQuery(q);
                }}
                onRemoveQuery={weatherSearchHistory.removeQuery}
                onClearHistory={weatherSearchHistory.clearHistory}
                variant="glass-dark"
                compact
              />

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 max-h-44 overflow-y-auto">
                {searchResults.map((city) => {
                  const isSelected = isSameWeatherLocation(city, location);
                  const isFav = favoriteCities.some((f) => isSameWeatherLocation(f, city));
                  return (
                    <div
                      key={`${city.name}-${city.latitude}-${city.longitude}`}
                      onClick={() => handleSelectCity(city)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleSelectCity(city);
                        }
                      }}
                      className={`px-3 py-2 rounded-2xl text-start text-xs transition-all cursor-pointer border flex items-center justify-between gap-2 ${
                        isSelected
                          ? 'bg-white text-slate-900 border-white font-bold shadow-sm'
                          : 'bg-white/10 hover:bg-white/20 text-white border-white/10'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-bold truncate">{city.name}</div>
                        <div
                          className={`text-[10px] truncate ${
                            isSelected ? 'text-slate-600' : 'text-white/65'
                          }`}
                        >
                          {city.admin1 || city.country}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => handleToggleFavorite(city, e)}
                        aria-label={`Favorite ${city.name}`}
                        className="w-7 h-7 rounded-full flex items-center justify-center shrink-0 hover:bg-black/10 cursor-pointer"
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            isFav
                              ? 'fill-amber-400 text-amber-400'
                              : isSelected
                              ? 'text-slate-400'
                              : 'text-white/55'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Main Scrollable Weather Canvas */}
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="relative z-10 flex-1 overflow-y-auto overscroll-contain pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pb-[calc(env(safe-area-inset-bottom)+84px)]"
        >
          <div className="max-w-6xl mx-auto pt-1 space-y-4">
            {isLoading && !normalizedData ? (
              <div className="py-6 space-y-4">
                <div className="flex items-center justify-center gap-2 text-white/85">
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span className="text-xs font-semibold">{wCopy.syncing}</span>
                </div>
                <ShimmerSkeleton variant="card-grid" count={4} />
              </div>
            ) : normalizedData ? (
              <>
                {viewportMode === 'tablet' ? (
                  /* Tablet (>=768px portrait & landscape): Asymmetric Left 5 Cols + Right 7 Cols */
                  <div className="grid grid-cols-12 gap-5 items-start">
                    <div className="col-span-5 space-y-4">
                      {renderHeroSection(false)}
                      {renderAiSummaryCard()}
                      {renderTenDayForecastCard()}
                    </div>
                    <div className="col-span-7 space-y-4">
                      {renderHourlyForecastCard()}
                      {renderBentoMetricsSection()}
                    </div>
                  </div>
                ) : viewportMode === 'phone-landscape' ? (
                  /* Phone Landscape (strict orientation:landscape & max-height:500px): Compact Row Hero + 2-Col Split */
                  <div className="space-y-3">
                    {renderHeroSection(true)}
                    <div className="grid grid-cols-12 gap-3.5 items-start">
                      <div className="col-span-5 space-y-3">
                        {renderAiSummaryCard()}
                        {renderTenDayForecastCard()}
                      </div>
                      <div className="col-span-7 space-y-3">
                        {renderHourlyForecastCard()}
                        {renderBentoMetricsSection()}
                      </div>
                    </div>
                  </div>
                ) : (
                  /* Phone Portrait (<768px vertical): Single-Column Flow + Full-Width AQI + 2x2 Bento Grid */
                  <div className="space-y-3.5">
                    {renderHeroSection(false)}
                    {renderAiSummaryCard()}
                    {renderHourlyForecastCard()}
                    {renderTenDayForecastCard()}
                    {renderBentoMetricsSection()}
                  </div>
                )}

                <div className="pt-1 pb-2 flex items-center justify-between text-[11px] text-white/65 font-mono tabular-nums px-1">
                  <span className="inline-flex items-center gap-2">
                    <span>{wCopy.footerTitle}</span>
                    {isOfflineSnapshot && (
                      <span className="text-amber-200/90">· {wCopy.offlineSnapshot}</span>
                    )}
                  </span>
                  <span>
                    {wCopy.updatedPrefix}
                    {new Date(normalizedData.updatedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: false,
                    })}
                  </span>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
