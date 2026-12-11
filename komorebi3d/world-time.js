// Game time policy: a fixed civil date in JST, with a repeating clock.
// The instant is UTC milliseconds; no dependence on the device time zone.
import {greenwichMeanSiderealAngle,localMeanSiderealAngle} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@7ab59773daffd284a23c1c33454272037d7c15b0/engine/universe/celestial/sidereal-time.js';
import {CELESTIAL_DATE,OBSERVER_LONGITUDE} from './celestial.js';
export const INITIAL_CIVIL_DATE=CELESTIAL_DATE;
const midnight=Date.parse(INITIAL_CIVIL_DATE+'T00:00:00+09:00');
export function worldTimeAt(minutes,longitude=OBSERVER_LONGITUDE){
 if(!Number.isFinite(minutes))throw new TypeError('Invalid world minutes');
 const minute=((Math.round(minutes)%1440)+1440)%1440;
 const epochMs=midnight+minute*60000;
 return Object.freeze({epochMs,civilDate:INITIAL_CIVIL_DATE,minutes:minute,utcOffsetMinutes:540,
  earthRotationAngle:greenwichMeanSiderealAngle(epochMs),localSiderealAngle:localMeanSiderealAngle(epochMs,longitude*Math.PI/180)});
}
