/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Die API läuft als eigener Prozess (`npm run server`); Dev-Server und Vorschau reichen `/api` dorthin durch.
 * `xfwd` gibt ihr den aufgerufenen Hostnamen mit (X-Forwarded-Host), den sie mit dem Origin vergleicht.
 */
const proxy = { '/api': { target: process.env.TYP0_API ?? 'http://localhost:8090', xfwd: true } }

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { proxy },
  preview: { proxy },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts'],
  },
})
