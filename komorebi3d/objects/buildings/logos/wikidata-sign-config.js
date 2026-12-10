import q1191685 from './facades/Q1191685.js?v=sign-config-20261201';
import q6137375 from './facades/Q6137375.js?v=sign-config-20261201';
import q259340 from './facades/Q259340.js?v=sign-config-20261201';
import q1038929 from './facades/Q1038929.js?v=sign-config-20261201';
export const WIKIDATA_SIGN_OVERRIDES=Object.freeze({
 Q1191685:{customFacade:q1191685}, // FamilyMart company QID: compatibility
 Q11247682:{customFacade:q1191685}, // FamilyMart storefront brand QID
 Q6137375:{customFacade:q6137375}, // Sukiya
 Q259340:{customFacade:q259340}, // Seven-Eleven
 Q1038929:{customFacade:q1038929}, // MINISTOP
 Q848773:{background:0xffdd4d}, // Matsuya
 Q11294597:{background:0x8e1439}, // Caffe Veloce
 Q4674469:{reversed:true}, // Acom
 Q244457:{reversed:true}, // Subway
 Q893011:{background:0xee7a00}, // Book Off
 Q1065819:{reversed:true}, // Mister Donut
 Q307110:{reversed:true} // au
});
export const hasCustomWikidataFacade=id=>typeof WIKIDATA_SIGN_OVERRIDES[id]?.customFacade==='function';
export const getCustomFacadeOptions=id=>WIKIDATA_SIGN_OVERRIDES[id]?.customFacade?.()??null;
