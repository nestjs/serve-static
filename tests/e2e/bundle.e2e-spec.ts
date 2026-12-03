import { join } from 'path';
import { build, type Rolldown } from 'vite';

describe('Bundle', () => {
  it.each([
    ['express', 'express.loader.ts'],
    ['@fastify/static', 'fastify.loader.ts']
  ])('should let bundlers see the "%s" package', async (name, file) => {
    const { output } = (await build({
      configFile: false,
      logLevel: 'silent',
      build: {
        ssr: join(import.meta.dirname, '..', '..', 'lib', 'loaders', file),
        write: false
      }
    })) as Rolldown.RolldownOutput;

    expect(output[0].dynamicImports).toContain(name);
  });
});
