export type CountdownCategory =
  | 'anniversary'
  | 'exam'
  | 'birthday'
  | 'holiday'
  | 'life';

export type CountdownCalendarType = 'solar' | 'lunar';

export type CountdownRepeatMode = 'none' | 'yearly' | 'monthly';

export type MorandiColorId =
  | 'ocean'
  | 'sage'
  | 'terracotta'
  | 'mauve'
  | 'ochre'
  | 'slate';

export interface CountdownItem {
  id: string;
  title: string;
  targetDate: string; // YYYY-MM-DD (solar equivalent date)
  calendarType: CountdownCalendarType;
  lunarYear?: number;
  lunarMonth?: number; // 1..12
  lunarDay?: number; // 1..30
  lunarIsLeap?: boolean;
  category: CountdownCategory;
  isPinned: boolean;
  themeColor: MorandiColorId;
  syncToCalendar: boolean;
  notes?: string;
  repeatMode: CountdownRepeatMode;
  createdAt: number;
  updatedAt?: number;
}
