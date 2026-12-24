import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { tanstackRouter } from '@tanstack/router-plugin/vite'
import { cloudflare } from '@cloudflare/vite-plugin'

export default defineConfig({
  // Two dev servers in one checkout must not share the folder their dependencies are built into.
  cacheDir: process.env.LOCAL_STATE ? `${process.env.LOCAL_STATE}/vite` : undefined,
  plugins: [
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    // The AI binding (web search) only exists remotely and needs a Cloudflare login,
    // so plain `pnpm dev` runs without it. `pnpm dev:remote` turns it on.
    // LOCAL_STATE keeps the local database in another folder than `.wrangler/state`, for the browser tests of an empty site.
    cloudflare({ remoteBindings: process.env.REMOTE_BINDINGS === '1', persistState: process.env.LOCAL_STATE ? { path: process.env.LOCAL_STATE } : true }),
  ],
})
