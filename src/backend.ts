import type { SpindleAPI } from 'lumiverse-spindle-types';
import { initCreatorNotesBackend } from './backend/index.js';

declare const spindle: SpindleAPI;

initCreatorNotesBackend(spindle);
