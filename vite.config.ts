import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { lodgeAuthPlugin } from './server/vite-plugin.js'

export default defineConfig({
  plugins: [react(), lodgeAuthPlugin()],
  base: process.env.VITE_BASE ?? '/',
  build: {
    rolldownOptions: {
      output: {
        // React and the router change rarely: their own file stays cached on phones across
        // Hunt4Food updates, so an update only re-downloads the app's own code.
        codeSplitting: {
          groups: [{ name: 'react', test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler|cookie|set-cookie-parser)[\\/]/ }],
        },
      },
    },
  },
})
