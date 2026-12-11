// Game time policy: a fixed civil date in JST, with a repeating clock.
// The instant is UTC milliseconds; no dependence on the device time zone.
import {earthRotationAngle} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@396cc0a8b9ed0c19948e972df481989b8d17b975/engine/universe/celestial/kinematics.js';
import {CELESTIAL_DATE} from './celestial.js';
export const INITIAL_CIVIL_DATE=CELESTIAL_DATE;
const midnight=Date.parse(INITIAL_CIVIL_DATE+'T00:00:00+09:00');
// Arbitrary orientation of the synthetic sky at the reference instant.
const referenceEpoch=Date.UTC(2026,0,1);
export function worldTimeAt(minutes){
 if(!Number.isFinite(minutes))throw new TypeError('Invalid world minutes');
 const minute=((Math.round(minutes)%1440)+1440)%1440;
 const epochMs=midnight+minute*60000;
 return Object.freeze({epochMs,civilDate:INITIAL_CIVIL_DATE,minutes:minute,utcOffsetMinutes:540,
  earthRotationAngle:earthRotationAngle((epochMs-referenceEpoch)/1000)});
}
