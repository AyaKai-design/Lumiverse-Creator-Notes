import type { SpindleFrontendContext, SpindleFrontendTeardown } from 'lumiverse-spindle-types';
import { initCreatorNotesFrontend } from './frontend/app.js';

export function setup(ctx: SpindleFrontendContext): SpindleFrontendTeardown {
  return initCreatorNotesFrontend(ctx);
}
