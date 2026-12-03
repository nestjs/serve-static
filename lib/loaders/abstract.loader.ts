import { Injectable } from '@nestjs/common';
import { AbstractHttpAdapter, ApplicationConfig } from '@nestjs/core';
import { join } from 'path';
import { ServeStaticModuleOptions } from '../interfaces/serve-static-options.interface.js';

@Injectable()
export abstract class AbstractLoader {
  public abstract register(
    httpAdapter: AbstractHttpAdapter,
    config: ApplicationConfig,
    options: ServeStaticModuleOptions[]
  ): void | Promise<void>;

  public getIndexFilePath(clientPath: string): string {
    return join(clientPath, 'index.html');
  }
}
