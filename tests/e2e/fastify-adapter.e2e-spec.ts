import { NestFactory } from '@nestjs/core';
import {
  FastifyAdapter,
  NestFastifyApplication
} from '@nestjs/platform-fastify';
import { AppModule } from '../src/app.module.js';
import { NoopLogger } from '../utils/noop-logger.js';
import request from 'supertest';

describe('Fastify adapter', () => {
  let app: NestFastifyApplication;

  describe('when "fallthrough" option is set to "true"', () => {
    beforeAll(async () => {
      app = await NestFactory.create(
        AppModule.withFallthrough(),
        new FastifyAdapter(),
        {
          logger: new NoopLogger()
        }
      );
      app.setGlobalPrefix('api');

      await app.init();
      await app.getHttpAdapter().getInstance().ready();
    });

    describe('GET /api', () => {
      it('should return "Hello, world!"', async () => {
        return app
          .inject({
            method: 'GET',
            url: '/api'
          })
          .then((result) => {
            expect(result.statusCode).toEqual(200);
            expect(result.payload).toEqual('Hello, world!');
          });
      });
    });

    describe('GET /', () => {
      it('should return HTML file', async () => {
        return app
          .inject({
            method: 'GET',
            url: '/'
          })
          .then((result) => {
            expect(result.statusCode).toEqual(200);
            expect(result.headers['content-type']).toMatch(/html/);
            expect(result.payload).toContain('Static website');
          });
      });
    });

    describe('GET /index.html', () => {
      it('should return index page', async () => {
        return app
          .inject({
            method: 'GET',
            url: '/index.html'
          })
          .then((result) => {
            expect(result.statusCode).toEqual(200);
            expect(result.payload).toContain('Static website');
          });
      });
    });

    describe('GET /logo.svg', () => {
      it('should return logo', async () => {
        return app
          .inject({
            method: 'GET',
            url: '/logo.svg'
          })
          .then((result) => {
            expect(result.statusCode).toEqual(200);
            expect(result.headers['content-type']).toMatch(/image/);
          });
      });
    });

    describe('when trying to get a non-existing file', () => {
      it('should returns index page', async () => {
        return app
          .inject({
            method: 'GET',
            url: '/404'
          })
          .then((result) => {
            expect(result.statusCode).toEqual(200);
            expect(result.payload).toContain('Static website');
          });
      });
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when "fallthrough" option is set to "false"', () => {
    beforeAll(async () => {
      app = await NestFactory.create(
        AppModule.withoutFallthrough(),
        new FastifyAdapter(),
        {
          logger: new NoopLogger()
        }
      );
      app.setGlobalPrefix('api');

      await app.init();
      await app.getHttpAdapter().getInstance().ready();
    });

    describe('GET /api', () => {
      it('should return "Hello, world!"', async () => {
        return app
          .inject({
            method: 'GET',
            url: '/api'
          })
          .then((result) => {
            expect(result.statusCode).toEqual(200);
            expect(result.payload).toEqual('Hello, world!');
          });
      });
    });

    describe('GET /', () => {
      it('should return HTML file', async () => {
        return app
          .inject({
            method: 'GET',
            url: '/'
          })
          .then((result) => {
            expect(result.statusCode).toEqual(200);
            expect(result.headers['content-type']).toMatch(/html/);
            expect(result.payload).toContain('Static website');
          });
      });
    });

    describe('GET /index.html', () => {
      it('should return index page', async () => {
        return app
          .inject({
            method: 'GET',
            url: '/index.html'
          })
          .then((result) => {
            expect(result.statusCode).toEqual(200);
            expect(result.payload).toContain('Static website');
          });
      });
    });

    describe('GET /logo.svg', () => {
      it('should return logo', async () => {
        return app
          .inject({
            method: 'GET',
            url: '/logo.svg'
          })
          .then((result) => {
            expect(result.statusCode).toEqual(200);
            expect(result.headers['content-type']).toMatch(/image/);
          });
      });
    });

    describe('when trying to get a non-existing file', () => {
      it('should return 404', async () => {
        return app
          .inject({
            method: 'GET',
            url: '/404'
          })
          .then((result) => {
            expect(result.statusCode).toEqual(404);
          });
      });
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when "transformIndexHtml" is set', () => {
    beforeAll(async () => {
      app = await NestFactory.create(
        AppModule.withTransformIndexHtml(),
        new FastifyAdapter(),
        {
          logger: new NoopLogger()
        }
      );
      app.setGlobalPrefix('api');

      await app.init();
      await app.getHttpAdapter().getInstance().ready();
    });

    describe('GET /some/spa/route', () => {
      it('should return the transformed index.html', async () => {
        return app
          .inject({
            method: 'GET',
            url: '/some/spa/route'
          })
          .then((result) => {
            expect(result.statusCode).toEqual(200);
            expect(result.headers['content-type']).toMatch(/html/);
            expect(result.payload).toContain('<h1>Static website</h1>');
            expect(result.payload).toContain('<!--/some/spa/route-->');
          });
      });
    });

    describe('GET /logo.svg', () => {
      it('should still return the untransformed static asset', async () => {
        return app
          .inject({
            method: 'GET',
            url: '/logo.svg'
          })
          .then((result) => {
            expect(result.statusCode).toEqual(200);
            expect(result.headers['content-type']).toMatch(/image/);
          });
      });
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when "transformIndexHtml" returns a Promise', () => {
    beforeAll(async () => {
      app = await NestFactory.create(
        AppModule.withAsyncTransformIndexHtml(),
        new FastifyAdapter(),
        {
          logger: new NoopLogger()
        }
      );
      app.setGlobalPrefix('api');

      await app.init();
      await app.getHttpAdapter().getInstance().ready();
    });

    it('should await the transform before responding', async () => {
      return app
        .inject({
          method: 'GET',
          url: '/some/other/route'
        })
        .then((result) => {
          expect(result.statusCode).toEqual(200);
          expect(result.payload).toContain('Async website');
        });
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when "transformIndexHtml" throws synchronously', () => {
    beforeAll(async () => {
      app = await NestFactory.create(
        AppModule.withThrowingTransformIndexHtml(),
        new FastifyAdapter(),
        {
          logger: new NoopLogger()
        }
      );
      app.setGlobalPrefix('api');

      await app.init();
      await app.getHttpAdapter().getInstance().ready();
    });

    it('should answer 500 and keep serving', async () => {
      const failed = await app.inject({
        method: 'GET',
        url: '/some/other/route'
      });
      expect(failed.statusCode).toEqual(500);

      const next = await app.inject({ method: 'GET', url: '/logo.svg' });
      expect(next.statusCode).toEqual(200);
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe.each([
    ['an error', new Error('setHeaders failed')],
    ['another value', 'setHeaders failed']
  ])('when "setHeaders" throws %s', (_, error) => {
    beforeAll(async () => {
      app = await NestFactory.create(
        AppModule.withThrowingSetHeaders(error),
        new FastifyAdapter(),
        {
          logger: new NoopLogger()
        }
      );
      app.setGlobalPrefix('api');

      await app.init();
      await app.getHttpAdapter().getInstance().ready();
    });

    it('should answer the fallback as a served file and keep serving', async () => {
      const file = await app.inject({ method: 'GET', url: '/index.html' });
      const fallback = await app.inject({
        method: 'GET',
        url: '/some/other/route'
      });
      expect(fallback.statusCode).toEqual(500);
      expect(fallback.payload).toEqual(file.payload);

      const next = await app.inject({ method: 'GET', url: '/logo.svg' });
      expect(next.statusCode).toEqual(200);
    });

    afterAll(async () => {
      await app.close();
    });
  });

  // One module, and so one options object, backs every app created from it,
  // as when an e2e suite creates a fresh app for each test.
  describe('when "useGlobalPrefix" is set and the module is reused', () => {
    const module = AppModule.withGlobalPrefix();

    for (const attempt of ['first', 'second']) {
      it(`should serve under the prefixed root in the ${attempt} app`, async () => {
        app = await NestFactory.create(module, new FastifyAdapter(), {
          logger: new NoopLogger()
        });
        app.setGlobalPrefix('api');

        await app.init();
        await app.getHttpAdapter().getInstance().ready();

        try {
          const result = await app.inject({
            method: 'GET',
            url: '/api/static/logo.svg'
          });
          expect(result.statusCode).toEqual(200);
        } finally {
          await app.close();
        }
      });
    }
  });
  // `setGlobalPrefix` stores the prefix as given, so the serve root has to be
  // built without assuming it is missing a leading slash: '/api' used to
  // produce a '//api/static' prefix, which no request matches.
  describe('when "useGlobalPrefix" is set to a differently shaped prefix', () => {
    for (const globalPrefix of ['api', '/api', '/api/']) {
      describe(`and the global prefix is "${globalPrefix}"`, () => {
        beforeAll(async () => {
          app = await NestFactory.create(
            AppModule.withGlobalPrefix(),
            new FastifyAdapter(),
            {
              logger: new NoopLogger()
            }
          );
          app.setGlobalPrefix(globalPrefix);

          await app.init();
          await app.getHttpAdapter().getInstance().ready();
        });

        it('should serve static files under the prefixed root', async () => {
          return app
            .inject({
              method: 'GET',
              url: '/api/static/logo.svg'
            })
            .then((result) => {
              expect(result.statusCode).toEqual(200);
            });
        });

        afterAll(async () => {
          await app.close();
        });
      });
    }
  });

  // One module, and so one options object, backs every app created from it,
  // whatever adapter each app runs on.
  describe('when the module was used by an express app first', () => {
    beforeAll(async () => {
      const module = AppModule.withFallthrough();

      const expressApp = await NestFactory.create(module, {
        logger: new NoopLogger()
      });
      expressApp.setGlobalPrefix('api');
      await expressApp.init();
      await expressApp.close();

      app = await NestFactory.create(module, new FastifyAdapter(), {
        logger: new NoopLogger()
      });
      app.setGlobalPrefix('api');

      await app.init();
      await app.getHttpAdapter().getInstance().ready();
    });

    it('should return index page for a client-side route', async () => {
      return app
        .inject({
          method: 'GET',
          url: '/some/spa/route'
        })
        .then((result) => {
          expect(result.statusCode).toEqual(200);
          expect(result.payload).toContain('Static website');
        });
    });

    afterAll(async () => {
      await app.close();
    });
  });

  // As in a bundle that renames classes
  describe('when the adapter class has another name', () => {
    beforeAll(async () => {
      class RenamedAdapter extends FastifyAdapter {}

      app = await NestFactory.create(
        AppModule.withFallthrough(),
        new RenamedAdapter(),
        {
          logger: new NoopLogger()
        }
      );
      app.setGlobalPrefix('api');

      await app.init();
      await app.getHttpAdapter().getInstance().ready();
    });

    it('should return index page', async () => {
      return app
        .inject({
          method: 'GET',
          url: '/index.html'
        })
        .then((result) => {
          expect(result.statusCode).toEqual(200);
          expect(result.payload).toContain('Static website');
        });
    });

    afterAll(async () => {
      await app.close();
    });
  });
});
