import { bootstrapApplication } from '@angular/platform-browser';
import type { BootstrapContext } from '@angular/platform-browser';
import { App } from './app/app';
import { appConfigServer } from './app/app.config.server';

/**
 * Build-time prerender entry (`outputMode: static`). Never served as a live
 * Node server in production.
 */
export default function (context: BootstrapContext): Promise<unknown> {
  return bootstrapApplication(App, appConfigServer, context).catch((err) => {
    console.error(err);
    throw err;
  });
}
