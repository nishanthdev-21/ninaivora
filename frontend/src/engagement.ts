export type HomeWidgets = { checkin: boolean; rhythm: boolean; reflection: boolean; recent: boolean }
export type ReminderSettings = { enabled: boolean; time: string; days: number[] }

export const defaultHomeWidgets: HomeWidgets = { checkin: true, rhythm: true, reflection: true, recent: true }
export const defaultReminderSettings: ReminderSettings = { enabled: false, time: '20:00', days: [0, 1, 2, 3, 4, 5, 6] }

export function readHomeWidgets(): HomeWidgets {
  try { return { ...defaultHomeWidgets, ...JSON.parse(localStorage.getItem('ninaivora.home-widgets') || '{}') as Partial<HomeWidgets> } }
  catch { return defaultHomeWidgets }
}

export function readReminderSettings(): ReminderSettings {
  try { return { ...defaultReminderSettings, ...JSON.parse(localStorage.getItem('ninaivora.reminders') || '{}') as Partial<ReminderSettings> } }
  catch { return defaultReminderSettings }
}
