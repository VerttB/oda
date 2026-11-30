import { getApiUrls } from './base-url'

const publicUrls = getApiUrls(import.meta.env.VITE_PUBLIC_BASE_URL ?? '')
const clientUrls =
  import.meta.env.DEV && !import.meta.env.SSR ? getApiUrls('/api') : publicUrls
const requestUrls =
  import.meta.env.SSR && process.env.API_INTERNAL_URL
    ? getApiUrls(process.env.API_INTERNAL_URL)
    : clientUrls

export const PUBLIC_API_BASE_URL = publicUrls.apiUrl
export const API_BASE_URL = requestUrls.apiUrl
export const API_ASSET_BASE_URL = clientUrls.rootUrl
