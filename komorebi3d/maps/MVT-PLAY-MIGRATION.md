# Play migration prerequisite

MVT single and multi-tile Devkit previews passed on iPhone Safari (user report 2026-12-31). The multi-tile log shows 9 tiles, 8013 buildings, 7834 meshes, one duplicate building slice, and a later 6-tile scene. The 573 ms log is generation start, not total latency.

The World import commit 2182fa9 changed existing map code relative to the Play pin 3430967, including the physical coordinate contract. Before updating Play's dependency, restore the existing production coordinate API and preserve XYZ clipping as a separate chart. createMapCoordinateFrame provides a stable physical chart for a multi-tile camera/actor. Do not use MVT geometry as editable OSM source. Existing Play and Builder pins remain unchanged. Other pre-existing differences (camera depth, ground properties, logo and building logic) need review before a broad pin update. No protected Engine reference, old map data or OSM storage changed by this prerequisite.
