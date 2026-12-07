import { bootstrapApplication } from '@angular/platform-browser';
import type { BootstrapContext } from '@angular/platform-browser';

import { App } from './app/app';
import { appConfigServer } from './app/app.config.server';

/**
 * Server entry: used by the prerenderer (outputMode: static), never served at
 * runtime. Must return the bootstrap promise — the prerenderer awaits the
 * ApplicationRef.
 */
export default function (context: BootstrapContext): Promise<unknown> {
  return bootstrapApplication(App, appConfigServer, context).catch((err) => {
    console.error(err);
    throw err;
  });
}
