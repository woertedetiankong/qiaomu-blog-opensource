'use client'

import { useEffect } from 'react'
import { isTheme, THEME_STORAGE_KEY, type Theme } from '@/lib/appearance'

export function AppearanceHydrator({ defaultTheme }: { defaultTheme: Theme }) {
  useEffect(() => {
    let theme = defaultTheme

    try {
      const savedTheme = window.localStorage.getItem(THEME_STORAGE_KEY)
      if (isTheme(savedTheme)) {
        theme = savedTheme
      }
    } catch {}

    if (theme !== 'default') {
      document.documentElement.setAttribute('data-theme', theme)
    } else {
      document.documentElement.removeAttribute('data-theme')
    }
  }, [defaultTheme])

  return null
}
