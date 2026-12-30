import { Injectable, NotFoundException } from '@nestjs/common';
import { loadPackage } from '@nestjs/common/utils/load-package.util.js';
import { AbstractHttpAdapter, ApplicationConfig } from '@nestjs/core';
import * as fs from 'fs';
import { ServeStaticModuleOptions } from '../interfaces/serve-static-options.interface.js';
import {
  DEFAULT_FASTIFY_RENDER_PATH,
  DEFAULT_ROOT_PATH
} from '../serve-static.constants.js';
import { normalizeGlobalPrefix } from '../utils/normalize-global-prefix.util.js';
import { validateGlobalPrefix } from '../utils/validate-global-prefix.util.js';
import { validatePath } from '../utils/validate-path.util.js';
import { AbstractLoader } from './abstract.loader.js';

@Injectable()
export class FastifyLoader extends AbstractLoader {
  public async register(
    httpAdapter: AbstractHttpAdapter,
    config: ApplicationConfig,
    optionsArr: ServeStaticModuleOptions[]
  ) {
    const app = httpAdapter.getInstance();
    const globalPrefix = config.getGlobalPrefix();
    const fastifyStatic = await loadPackage(
      '@fastify/static',
      'ServeStaticModule',
      () => import('@fastify/static')
    );

    optionsArr.forEach((options) => {
      const renderPath = options.renderPath ?? DEFAULT_FASTIFY_RENDER_PATH;

      const clientPath = options.rootPath ?? DEFAULT_ROOT_PATH;
      const indexFilePath = this.getIndexFilePath(clientPath);

      // The options object outlives this call: it is shared by every app
      // created from the same module, e.g. one per test. Prefixing it in place
      // would prepend the global prefix again on each of them.
      let serveRoot = options.serveRoot;
      if (
        globalPrefix &&
        options.useGlobalPrefix &&
        validateGlobalPrefix(globalPrefix)
      ) {
        serveRoot = `${normalizeGlobalPrefix(globalPrefix)}${serveRoot || ''}`;
      }

      const renderFn = (req: any, res: any) => {
        if (!options.serveStaticOptions?.fallthrough) {
          const error = new NotFoundException();
          res.status(error.getStatus()).send(error.getResponse());
          return;
        }

        fs.stat(indexFilePath, (err, stat) => {
          if (err) {
            const error = new NotFoundException();
            res.status(error.getStatus()).send(error.getResponse());
            return;
          }

          if (options.serveStaticOptions?.setHeaders) {
            // An error thrown inside this callback would take down the process.
            // Sent as the reply, it is handled as for any other file: logged,
            // and answered by the exception filters.
            try {
              options.serveStaticOptions.setHeaders(res, indexFilePath, stat);
            } catch (setHeadersErr) {
              res.send(
                setHeadersErr instanceof Error
                  ? setHeadersErr
                  : new Error('"setHeaders" failed', { cause: setHeadersErr })
              );
              return;
            }
          }

          if (options.transformIndexHtml) {
            fs.readFile(indexFilePath, 'utf8', (readErr, data) => {
              if (readErr) {
                const error = new NotFoundException();
                res.status(error.getStatus()).send(error.getResponse());
                return;
              }

              new Promise<string>((resolve) =>
                resolve(options.transformIndexHtml!(data, req))
              )
                .then((html) => res.type('text/html').send(html))
                .catch(() => {
                  res.status(500).send({
                    statusCode: 500,
                    message: 'Internal Server Error'
                  });
                });
            });
            return;
          }

          const stream = fs.createReadStream(indexFilePath);
          res.type('text/html').send(stream);
        });
      };

      if (serveRoot) {
        app.register(fastifyStatic, {
          root: clientPath,
          ...(options.serveStaticOptions || {}),
          wildcard: false,
          prefix: serveRoot
        });

        const prefixedRenderPath =
          typeof serveRoot === 'string'
            ? serveRoot + validatePath(renderPath as string)
            : serveRoot;

        app.get(prefixedRenderPath, renderFn);
      } else {
        app.register(fastifyStatic, {
          root: clientPath,
          ...(options.serveStaticOptions || {}),
          wildcard: false
        });
        app.get(renderPath, renderFn);
      }
    });
  }
}
