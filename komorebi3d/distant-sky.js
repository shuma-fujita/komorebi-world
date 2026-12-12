// Observed stars remain fixed in the inertial equatorial frame.
import {createObservedStarField} from 'https://cdn.jsdelivr.net/gh/shuma-fujita/komorebi-engine@601b32dfa9c0b3ed91bbbb9ea61c7062f7df4349/engine/universe/celestial/observed-stars.js';
import catalog from './celestial-data/hyg-v41-mag6.json' with {type:'json'};
const rad=Math.PI/180;
export const STAR_FIELD=createObservedStarField(catalog.stars.map(([id,ra,dec,magnitude,colorIndex])=>({id,raRadians:ra*rad,decRadians:dec*rad,magnitude,colorIndex})));
