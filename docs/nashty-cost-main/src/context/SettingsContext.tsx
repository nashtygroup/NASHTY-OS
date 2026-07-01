import { createContext, useContext, useEffect, useState, ReactNode } from 'react'
import { SettingsService } from '@/lib/services'
import type { Settings } from '@/types'
import { DEFAULT_SETTINGS } from '@/types'

interface SettingsCtx { settings: Settings; saveSettings(s: Settings): Promise<void> }
const SettingsContext = createContext<SettingsCtx>({} as SettingsCtx)

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  useEffect(() => SettingsService.subscribe(setSettings), [])
  return (
    <SettingsContext.Provider value={{ settings, saveSettings: SettingsService.save }}>
      {children}
    </SettingsContext.Provider>
  )
}
export const useSettings = () => useContext(SettingsContext)
