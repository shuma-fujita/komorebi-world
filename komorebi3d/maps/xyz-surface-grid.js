import {ZOOM,EXTENT,tileKey,vertexWgs84} from './xyz-mvt-grid.js';
const N=2**ZOOM;
// Local metric chart for clipping only. Physical positions are computed by WGS84.
export function createXyzSurfaceGrid(tile){
 const {x,y,z}=tile;
 if(z!==ZOOM||tile.extent!==EXTENT)throw new Error('Invalid XYZ surface tile');
 tileKey(x,y);
 const p=vertexWgs84(x,y,EXTENT/2,EXTENT/2);
 const center={latitude:p.lat,longitude:p.lon};
 const halfSize=Math.PI*6378137/N*Math.cos(p.lat*Math.PI/180);
 return {center,halfSize,
  xy(point){
   const u=(point.lon+180)/360*N-x;
   const v=(1-Math.asinh(Math.tan(point.lat*Math.PI/180))/Math.PI)*N/2-y;
   return [(u-.5)*2*halfSize,(v-.5)*2*halfSize];
  },
  geodetic(east,south){
   const q=vertexWgs84(x,y,(east/(2*halfSize)+.5)*EXTENT,(south/(2*halfSize)+.5)*EXTENT);
   return {latitude:q.lat,longitude:q.lon};
  }
 };
}
