// Imported by index.js straight after dotenv and before every lane, because
// each lane reads CLAUDE_BIN once, as it loads. See lib/photoWall.js.
import { raisePhotoWall } from './photoWall.js';
import { raiseJournalWall } from './journalWall.js';

if (raisePhotoWall()) console.log('photo wall up: no agent can open Progress Photos');
else console.error('photo wall NOT up: agents could open Progress Photos');
console.log(raiseJournalWall() ? 'journal wall up: no agent can open Wiki/Journal' : 'journal open to agents (his setting, or no wall on this machine)');
