import {
  ConflictException,
  INestApplication,
  PayloadTooLargeException
} from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { cpSync, mkdtempSync, rmSync } from 'fs';
import { Server } from 'net';
import { tmpdir } from 'os';
import { join, relative } from 'path';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { NoopLogger } from '../utils/noop-logger.js';

describe('Express adapter', () => {
  let server: Server;
  let app: INestApplication;

  describe('when middleware throws generic error', () => {
    beforeAll(async () => {
      app = await NestFactory.create(AppModule.withDefaults(), {
        logger: new NoopLogger()
      });
      app.use((_req, _res, next) => next(new Error('Something went wrong')));

      server = app.getHttpServer();
      await app.init();
    });

    describe('GET /index.html', () => {
      it('should return Iternal Server Error', async () => {
        return request(server).get('/index.html').expect(500);
      });
    });
  });

  describe('when sendFile fails after the response has started', () => {
    let callbackError: Error | undefined;
    let sendFileCalled: boolean;
    let destroyed: boolean;

    // `sendFile` reports failures through its error callback, but by then the
    // response is already on the wire. Standing in for that keeps the test
    // deterministic: a real mid-stream disconnect is a race.
    //
    // In production the callback runs inside a `setImmediate`, so anything it
    // throws escapes the middleware chain and takes down the process. Here it
    // is captured so the test can assert nothing was thrown at all.
    const createApp = async (failure: Error) => {
      callbackError = undefined;
      sendFileCalled = false;
      destroyed = false;

      app = await NestFactory.create(AppModule.withDefaults(), {
        logger: new NoopLogger()
      });

      app.use((_req: any, res: any, next: Function) => {
        res.sendFile = (
          _path: string,
          _options: unknown,
          callback: Function
        ) => {
          sendFileCalled = true;
          res.writeHead(200, { 'Content-Type': 'text/html' });
          res.write('<!doctype html>');

          const realDestroy = res.destroy.bind(res);
          res.destroy = (...args: unknown[]) => {
            destroyed = true;
            return realDestroy(...args);
          };

          try {
            callback(failure);
          } catch (error) {
            callbackError = error as Error;
          }
          if (!destroyed && !res.writableEnded) {
            res.end();
          }
        };
        next();
      });

      server = app.getHttpServer();
      await app.init();
    };

    afterEach(async () => {
      await app.close();
    });

    // An unknown path is what reaches the SPA fallback; "/" is served straight
    // from disk by express.static and never calls sendFile. Both cases assert
    // `sendFileCalled` so they fail loudly rather than passing vacuously if the
    // request ever stops reaching the fallback.
    describe('GET /some/spa/route', () => {
      it('should not try to respond again once the headers are sent', async () => {
        await createApp(
          Object.assign(new Error('Request aborted'), { code: 'ECONNABORTED' })
        );

        await request(server)
          .get('/some/spa/route')
          .catch(() => undefined);

        expect(sendFileCalled).toBe(true);
        expect(callbackError).toBeUndefined();
      });

      it('should tear the connection down when the file fails mid-stream', async () => {
        // Not an abort: the socket is alive, but `send` has already committed a
        // Content-Length the truncated body cannot satisfy, so the client hangs
        // unless the response is destroyed.
        await createApp(
          Object.assign(new Error('EIO: read failed'), { code: 'EIO' })
        );

        await request(server)
          .get('/some/spa/route')
          .catch(() => undefined);

        expect(sendFileCalled).toBe(true);
        expect(callbackError).toBeUndefined();
        expect(destroyed).toBe(true);
      });
    });
  });

  describe('when "fallthrough" option is set to "true"', () => {
    beforeAll(async () => {
      app = await NestFactory.create(AppModule.withFallthrough(), {
        logger: new NoopLogger()
      });
      app.setGlobalPrefix('api');

      server = app.getHttpServer();
      await app.init();
    });

    describe('GET /api', () => {
      it('should return "Hello, world!"', async () => {
        return request(server).get('/api').expect(200).expect('Hello, world!');
      });
    });

    describe('GET /', () => {
      it('should return HTML file', async () => {
        return request(server)
          .get('/')
          .expect(200)
          .expect('Content-Type', /html/);
      });
    });

    describe('GET /index.html', () => {
      it('should return index page', async () => {
        return request(server)
          .get('/index.html')
          .expect(200)
          .expect('Content-Type', /html/)
          .expect(/Static website/);
      });
    });

    describe('GET /logo.svg', () => {
      it('should return logo', async () => {
        return request(server)
          .get('/logo.svg')
          .expect(200)
          .expect('Content-Type', /image/);
      });
    });

    describe('when trying to get a non-existing file', () => {
      it('should return index page', async () => {
        return request(server)
          .get('/404')
          .expect(200)
          .expect('Content-Type', /html/)
          .expect(/Static website/);
      });
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when exclude is a RegExp', () => {
    beforeAll(async () => {
      app = await NestFactory.create(AppModule.withRegexExclude(), {
        logger: new NoopLogger()
      });

      server = app.getHttpServer();
      await app.init();
    });

    describe('GET /api', () => {
      it('should return 404 for excluded route', async () => {
        return request(server)
          .get('/api')
          .expect(404)
          .expect(/Not Found/);
      });
    });

    describe('GET /', () => {
      it('should return HTML file', async () => {
        return request(server)
          .get('/')
          .expect(200)
          .expect('Content-Type', /html/);
      });
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when exclude is a RegExp carrying the global flag', () => {
    beforeAll(async () => {
      app = await NestFactory.create(AppModule.withGlobalRegexExclude(), {
        logger: new NoopLogger()
      });

      server = app.getHttpServer();
      await app.init();
    });

    // `RegExp.prototype.test` advances `lastIndex` on a global pattern, and the
    // same instance is reused for every request, so matching with it would make
    // this alternate 404, 200, 404, 200 rather than excluding consistently.
    describe('GET /api repeatedly', () => {
      it('should stay excluded across consecutive requests', async () => {
        const statuses: number[] = [];
        for (let i = 0; i < 4; i++) {
          const response = await request(server).get('/api');
          statuses.push(response.status);
        }

        expect(statuses).toEqual([404, 404, 404, 404]);
      });
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when "fallthrough" option is set to "false"', () => {
    beforeAll(async () => {
      app = await NestFactory.create(AppModule.withoutFallthrough(), {
        logger: new NoopLogger()
      });
      app.setGlobalPrefix('api');

      server = app.getHttpServer();
      await app.init();
    });

    describe('GET /api', () => {
      it('should return "Hello, world!"', async () => {
        return request(server).get('/api').expect(200).expect('Hello, world!');
      });
    });

    describe('GET /', () => {
      it('should return HTML file', async () => {
        return request(server)
          .get('/')
          .expect(200)
          .expect('Content-Type', /html/);
      });
    });

    describe('GET /index.html', () => {
      it('should return index page', async () => {
        return request(server)
          .get('/index.html')
          .expect(200)
          .expect('Content-Type', /html/)
          .expect(/Static website/);
      });
    });

    describe('GET /logo.svg', () => {
      it('should return logo', async () => {
        return request(server)
          .get('/logo.svg')
          .expect(200)
          .expect('Content-Type', /image/);
      });
    });

    describe('when trying to get a non-existing file', () => {
      it('should return 404', async () => {
        return request(server)
          .get('/404')
          .expect(404)
          .expect(/Not Found/)
          .expect(/Cannot GET \/404/);
      });
    });

    describe('when trying to hit a non-existing route under the excluded path', () => {
      it('should return 404', async () => {
        return request(server)
          .get('/api/404')
          .expect(404)
          .expect(/Not Found/)
          .expect(/Cannot GET \/api\/404/);
      });
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when error happens in the previous middleware', () => {
    beforeAll(async () => {
      app = await NestFactory.create(AppModule.withDefaults(), {
        logger: new NoopLogger()
      });

      app.use((_req, _res, next) => {
        next(new PayloadTooLargeException());
      });

      app.setGlobalPrefix('api');

      server = app.getHttpServer();
      await app.init();
    });

    it('should return 413', async () => {
      return request(server)
        .get('/api')
        .expect(413)
        .expect(/Payload Too Large/);
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when a non-http error happens in the previous middleware', () => {
    beforeAll(async () => {
      app = await NestFactory.create(AppModule.withDefaults(), {
        logger: new NoopLogger()
      });

      app.use((_req, _res, next) => {
        next(new TypeError('genuine server fault'));
      });

      app.setGlobalPrefix('api');

      server = app.getHttpServer();
      await app.init();
    });

    // An excluded route must not turn a genuine fault into a 404: that reports
    // a server error as a client one, so it never trips 5xx alerting.
    it('should return 500 on an excluded route', async () => {
      return request(server).get('/api').expect(500);
    });

    it('should return 500 on a non-excluded route', async () => {
      return request(server).get('/some/spa/route').expect(500);
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when the previous middleware error mentions ENOENT', () => {
    beforeAll(async () => {
      app = await NestFactory.create(AppModule.withDefaults(), {
        logger: new NoopLogger()
      });

      app.use((_req, _res, next) => {
        next(new ConflictException('ENOENT: upstream said so'));
      });

      app.setGlobalPrefix('api');

      server = app.getHttpServer();
      await app.init();
    });

    // The static-file handling keys off ENOENT, so an application exception
    // that merely mentions it must still keep its own status rather than being
    // rewritten as a 404.
    it('should keep the original status on an excluded route', async () => {
      return request(server).get('/api').expect(409);
    });

    it('should keep the original status on a non-excluded route', async () => {
      return request(server).get('/some/spa/route').expect(409);
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when an excluded route misses a static file', () => {
    beforeAll(async () => {
      app = await NestFactory.create(AppModule.withDefaults(), {
        logger: new NoopLogger()
      });
      // The leading slash is load-bearing on @nestjs/platform-express@12:
      // `setNotFoundHandler` mounts the handler with `app.use(prefix, router)`
      // without normalizing the prefix, so a bare 'api' never matches under
      // Express 5 and the request falls through to Express's HTML 404. Restore
      // 'api' once that is fixed upstream.
      app.setGlobalPrefix('/api');

      server = app.getHttpServer();
      await app.init();
    });

    it('should report a plain 404 without leaking the filesystem path', async () => {
      const response = await request(server).get('/api/404').expect(404);

      expect(response.body.message).toBe('Cannot GET /api/404');
      expect(JSON.stringify(response.body)).not.toMatch(/ENOENT|client/);
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when "transformIndexHtml" is set', () => {
    beforeAll(async () => {
      app = await NestFactory.create(AppModule.withTransformIndexHtml(), {
        logger: new NoopLogger()
      });

      server = app.getHttpServer();
      await app.init();
    });

    describe('GET /some/spa/route', () => {
      it('should return the transformed index.html', async () => {
        const response = await request(server)
          .get('/some/spa/route')
          .expect(200)
          .expect('Content-Type', /html/);

        expect(response.text).toContain('<h1>Static website</h1>');
        expect(response.text).toContain('<!--/some/spa/route-->');
      });
    });

    describe('GET /logo.svg', () => {
      it('should still return the untransformed static asset', async () => {
        return request(server)
          .get('/logo.svg')
          .expect(200)
          .expect('Content-Type', /image/);
      });
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when "transformIndexHtml" returns a Promise', () => {
    beforeAll(async () => {
      app = await NestFactory.create(AppModule.withAsyncTransformIndexHtml(), {
        logger: new NoopLogger()
      });

      server = app.getHttpServer();
      await app.init();
    });

    it('should await the transform before responding', async () => {
      const response = await request(server)
        .get('/some/other/route')
        .expect(200);

      expect(response.text).toContain('Async website');
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when "transformIndexHtml" throws synchronously', () => {
    beforeAll(async () => {
      app = await NestFactory.create(
        AppModule.withThrowingTransformIndexHtml(),
        {
          logger: new NoopLogger()
        }
      );

      server = app.getHttpServer();
      await app.init();
    });

    it('should answer 500 and keep serving', async () => {
      await request(server).get('/some/other/route').expect(500);
      await request(server).get('/logo.svg').expect(200);
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when the SPA fallback index.html is missing', () => {
    beforeAll(async () => {
      app = await NestFactory.create(AppModule.withMissingIndex(), {
        logger: new NoopLogger()
      });

      server = app.getHttpServer();
      await app.init();
    });

    it('should not leak the filesystem path', async () => {
      const response = await request(server).get('/some-spa-route').expect(404);

      expect(JSON.stringify(response.body)).not.toMatch(/ENOENT|nonexistent/);
      expect(response.body.message).toMatch(/Cannot GET/);
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when serveRoot is combined with a RegExp renderPath', () => {
    beforeAll(async () => {
      app = await NestFactory.create(
        AppModule.withServeRootAndRegexRenderPath(),
        {
          logger: new NoopLogger()
        }
      );

      server = app.getHttpServer();
      await app.init();
    });

    it('should render the index under the serveRoot', async () => {
      const response = await request(server).get('/static/app').expect(200);
      expect(response.text).toMatch(/Static website/);
    });

    it('should not render the index outside the serveRoot', async () => {
      await request(server).get('/app').expect(404);
    });

    afterAll(async () => {
      await app.close();
    });
  });

  describe('when serveRoot is combined with an alternation RegExp renderPath', () => {
    beforeAll(async () => {
      app = await NestFactory.create(
        AppModule.withServeRootAndAlternationRegexRenderPath(),
        {
          logger: new NoopLogger()
        }
      );

      server = app.getHttpServer();
      await app.init();
    });

    it('should render the index for every branch under the serveRoot', async () => {
      await request(server).get('/static/app').expect(200);
      await request(server).get('/static/admin').expect(200);
    });

    it('should not render the index for a branch outside the serveRoot', async () => {
      await request(server).get('/admin').expect(404);
      await request(server).get('/x/admin').expect(404);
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
        app = await NestFactory.create(module, {
          logger: new NoopLogger()
        });
        app.setGlobalPrefix('api');

        server = app.getHttpServer();
        await app.init();

        try {
          await request(server).get('/api/static/logo.svg').expect(200);
        } finally {
          await app.close();
        }
      });
    }
  });
  // `setGlobalPrefix` stores the prefix as given, so the serve root has to be
  // built without assuming it is missing a leading slash: '/api' used to
  // produce a '//api/static' mount, which no request matches.
  describe('when "useGlobalPrefix" is set to a differently shaped prefix', () => {
    for (const globalPrefix of ['api', '/api', '/api/']) {
      describe(`and the global prefix is "${globalPrefix}"`, () => {
        beforeAll(async () => {
          app = await NestFactory.create(AppModule.withGlobalPrefix(), {
            logger: new NoopLogger()
          });
          app.setGlobalPrefix(globalPrefix);

          server = app.getHttpServer();
          await app.init();
        });

        it('should serve static files under the prefixed root', async () => {
          return request(server).get('/api/static/logo.svg').expect(200);
        });

        afterAll(async () => {
          await app.close();
        });
      });
    }
  });

  // Nuxt builds the client into `.output/public`. Folders above the root are
  // not part of the request, so a dot in their names must not hide the page.
  describe('when the root path is inside a dot folder', () => {
    let tmpDir: string;

    beforeAll(async () => {
      tmpDir = mkdtempSync(join(tmpdir(), 'serve-static-'));
      const rootPath = join(tmpDir, '.output', 'public');
      cpSync(join(import.meta.dirname, '..', 'client'), rootPath, {
        recursive: true
      });

      app = await NestFactory.create(AppModule.withRootPath(rootPath), {
        logger: new NoopLogger()
      });

      server = app.getHttpServer();
      await app.init();
    });

    it('should return index page for a client-side route', async () => {
      return request(server)
        .get('/some/spa/route')
        .expect(200)
        .expect(/Static website/);
    });

    afterAll(async () => {
      await app.close();
      rmSync(tmpDir, { recursive: true, force: true });
    });
  });

  // `rootPath` defaults to the relative 'client'.
  describe('when the root path is relative', () => {
    beforeAll(async () => {
      const rootPath = relative(
        process.cwd(),
        join(import.meta.dirname, '..', 'client')
      );

      app = await NestFactory.create(AppModule.withRootPath(rootPath), {
        logger: new NoopLogger()
      });

      server = app.getHttpServer();
      await app.init();
    });

    it('should return index page for a client-side route', async () => {
      return request(server)
        .get('/some/spa/route')
        .expect(200)
        .expect(/Static website/);
    });

    afterAll(async () => {
      await app.close();
    });
  });

  // One module, and so one options object, backs every app created from it,
  // whatever adapter each app runs on.
  describe('when the module was used by a fastify app first', () => {
    beforeAll(async () => {
      const module = AppModule.withDefaults();

      const fastifyApp = await NestFactory.create(
        module,
        new FastifyAdapter(),
        { logger: new NoopLogger() }
      );
      fastifyApp.setGlobalPrefix('api');
      await fastifyApp.init();
      await fastifyApp.close();

      app = await NestFactory.create(module, {
        logger: new NoopLogger()
      });
      app.setGlobalPrefix('api');

      server = app.getHttpServer();
      await app.init();
    });

    it('should return index page for a client-side route', async () => {
      return request(server)
        .get('/some/spa/route')
        .expect(200)
        .expect(/Static website/);
    });

    afterAll(async () => {
      await app.close();
    });
  });
});
