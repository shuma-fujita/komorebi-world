// Logo registry: brand identity is independent of any OSM amenity/shop category.
// Existing facade painters and brand definitions remain stable during migration.
import {kaikatsu} from '../../leisure/kaikatsu.js?v=kaikatsu-name-v1-20261122';
import {bamiyan} from '../../food/bamiyan.js?v=food-bamiyan-v1-20261122';
import {isomaru} from '../../food/isomaru.js?v=isomaru-wide-v1-20261122';
import {hoshino} from './hoshino.js?v=hoshino-coffee-logo-v1-20261123';
import {paintKaikatsuFacade} from '../../leisure/kaikatsu-sign.js?v=roof-facade-color-20261206';
import {paintBamiyanFacade} from '../../food/bamiyan-sign.js?v=roof-facade-color-20261206';
import {paintIsomaruFacade} from '../../food/isomaru-sign.js?v=roof-facade-color-20261206';
import {paintHoshinoFacade} from './hoshino-sign.js?v=roof-facade-color-20261206';
import {welcia} from './welcia.js?v=welcia-png-v1-20261124';
import {paintWelciaFacade} from './welcia-sign.js?v=roof-facade-color-20261206';
import {doutor} from './doutor.js?v=doutor-daikokuya-v1-20261124';
import {paintDoutorFacade} from './doutor-sign.js?v=roof-facade-color-20261206';
import {daikokuya} from './daikokuya.js?v=doutor-daikokuya-v1-20261124';
import {paintDaikokuyaFacade} from './daikokuya-sign.js?v=roof-facade-color-20261206';
import {mosBurger} from './mos-burger.js?v=mos-burger-v1-20261125';
import {paintMosBurgerFacade} from './mos-burger-sign.js?v=roof-facade-color-20261206';
import {matsumotoKiyoshi} from './matsumoto-kiyoshi.js?v=matsumoto-kiyoshi-v1-20261127';
import {paintMatsumotoKiyoshiFacade} from './matsumoto-kiyoshi-sign.js?v=roof-facade-color-20261206';
export const LOGO_BRANDS=Object.freeze([
 {brand:kaikatsu,paint:paintKaikatsuFacade},
 {brand:bamiyan,paint:paintBamiyanFacade},
 {brand:isomaru,paint:paintIsomaruFacade},
 {brand:hoshino,paint:paintHoshinoFacade},
 {brand:doutor,paint:paintDoutorFacade},
 {brand:daikokuya,paint:paintDaikokuyaFacade},
 {brand:welcia,paint:paintWelciaFacade},
 {brand:mosBurger,paint:paintMosBurgerFacade},
 {brand:matsumotoKiyoshi,paint:paintMatsumotoKiyoshiFacade}
]);
