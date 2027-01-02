'use client'

import { useEffect, useState } from 'react'

const THEME_KEY = 'kiteos_theme'
type Theme = 'light' | 'dark'

function aplicarTema(theme: Theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {
    // storage indisponível (modo privado) — tema vale só na sessão
  }
}

/** Hook de tema claro/escuro com persistência (fundação sobre tokens `.dark` do Tailwind v4). */
export function useTema() {
  const [tema, setTema] = useState<Theme>('light')

  useEffect(() => {
    let salvo: string | null = null
    try {
      salvo = localStorage.getItem(THEME_KEY)
    } catch {
      salvo = null
    }
    const inicial: Theme = salvo === 'dark' || salvo === 'light' ? salvo : 'light'
    setTema(inicial)
    document.documentElement.classList.toggle('dark', inicial === 'dark')
  }, [])

  const alternar = () => {
    setTema((atual) => {
      const proximo: Theme = atual === 'dark' ? 'light' : 'dark'
      aplicarTema(proximo)
      return proximo
    })
  }

  return { tema, alternar }
}
