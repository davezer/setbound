import { db } from '$lib/server/db';
import { loadSetLibrary } from '$lib/server/set-library.js';
export const load=({platform})=>loadSetLibrary(db(platform),'non-sports');
