import { useEffect, useState } from 'react'

function normalizeHash(hashValue) {
  const stripped = hashValue.replace(/^#/, '')

  if (!stripped) {
    return '/'
  }

  return stripped.startsWith('/') ? stripped : `/${stripped}`
}

export function useHashRoute() {
  const [route, setRoute] = useState(() => normalizeHash(window.location.hash))

  useEffect(() => {
    const handleHashChange = () => {
      setRoute(normalizeHash(window.location.hash))
    }

    window.addEventListener('hashchange', handleHashChange)

    return () => {
      window.removeEventListener('hashchange', handleHashChange)
    }
  }, [])

  const navigate = (nextRoute) => {
    const normalizedRoute = nextRoute.startsWith('/') ? nextRoute : `/${nextRoute}`

    if (window.location.hash === `#${normalizedRoute}`) {
      setRoute(normalizedRoute)
      return
    }

    window.location.hash = normalizedRoute
  }

  return [route, navigate]
}
