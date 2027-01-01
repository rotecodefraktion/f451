import { defineConfig } from 'vitest/config'

// Logic in lib/, and the server-rendered markup of single components. No DOM.
export default defineConfig({
  // tsconfig keeps JSX for Next.js; here it has to be compiled.
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    environment: 'node',
    include: ['lib/**/*.test.ts', 'components/**/*.test.ts'],
  },
})
