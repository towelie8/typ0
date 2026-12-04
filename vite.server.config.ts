import { defineConfig } from 'vite'

/** Bündelt die API (`server/`) samt der mit dem Browser geteilten Logik aus `src/` zu einer Datei für Node. */
export default defineConfig({
  build: {
    ssr: 'server/main.ts',
    outDir: 'dist-server',
    target: 'node24',
    rollupOptions: { output: { entryFileNames: 'server.js' } },
  },
})
