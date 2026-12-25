"""Synthetic PBF/OSM fixture: full rings, hole, crossing ways, no tag mutation."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

path = Path(__file__).resolve().parents[1] / "export-geofabrik-matsudo-2km.py"
spec = importlib.util.spec_from_file_location("terrain_export", path)
exporter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(exporter)

class TerrainExport(unittest.TestCase):
    def test_allowlist(self):
        for tags in ({"natural":"water"}, {"natural":"wood"}, {"landuse":"grass"},
                     {"landuse":"farmland"}, {"waterway":"river"},
                     {"man_made":"bridge"}, {"bridge":"yes"}):
            self.assertTrue(exporter.relevant_way(tags))
        for tags in ({"natural":"tree"}, {"landuse":"residential"}, {"power":"tower"},
                     {"bridge":"no"}):
            self.assertFalse(exporter.relevant_way(tags))

    def test_full_relation_and_ways(self):
        # Outer ring surrounds the entire tile; no vertex lies within it.
        coords = [(139.87,35.76),(139.93,35.76),(139.93,35.81),(139.87,35.81),
                  (139.898,35.782),(139.899,35.782),(139.899,35.783),(139.898,35.783),
                  (139.86,35.78444),(139.94,35.78444)]
        nodes = "".join(f'<node id="{i}" version="1" lon="{lon}" lat="{lat}"/>'
                        for i,(lon,lat) in enumerate(coords,1))
        def way(id, refs, tags=""):
            return f'<way id="{id}" version="1">'+ "".join(f'<nd ref="{n}"/>' for n in refs)+tags+'</way>'
        ways = (way(101,[1,2,3])+way(102,[3,4,1])+way(103,[5,6,7,8,5])
                +way(104,[9,10],'<tag k="waterway" v="river"/>')
                +way(105,[5,6,7,8,5],'<tag k="natural" v="tree"/>')
                +way(106,[1,2,3,4,1],'<tag k="waterway" v="riverbank"/>')
                +way(107,[9,10],'<tag k="highway" v="primary"/><tag k="bridge" v="yes"/>'))
        relation = ('<relation id="201" version="2"><member type="way" ref="101" role="outer"/>'
                    '<member type="way" ref="102" role="outer"/><member type="way" ref="103" role="inner"/>'
                    '<tag k="type" v="multipolygon"/><tag k="natural" v="water"/>'
                    '<tag k="water" v="river"/></relation>')
        with tempfile.TemporaryDirectory() as temp:
            source = Path(temp)/"fixture.osm"
            source.write_text('<osm version="0.6">'+nodes+ways+relation+'</osm>')
            dest = Path(temp)/"out"
            exporter.export(source,dest,minimum_pbf_bytes=0,minimum_counts=(0,0,0))
            idx = json.loads((dest/"index.json").read_text())
            doc = json.loads((dest/idx["tiles"]["0_0"]).read_text())
            report = json.loads((dest/"validation-report.json").read_text())
            elements = {(e["type"],e["id"]):e for e in doc["elements"]}
            self.assertEqual(set(elements),{("way",104),("way",106),("way",107),("relation",201)})
            r = elements["relation",201]
            self.assertEqual(r["version"],2)
            self.assertIs(r["visible"], True)
            self.assertEqual(elements["way",104]["nodes"], [9,10])
            self.assertIs(elements["way",104]["visible"], True)
            self.assertEqual(len(r["members"]),3)
            self.assertEqual(len(r["polygons"]),1)
            self.assertEqual(len(r["polygons"][0]["outer"]),5)
            self.assertEqual(len(r["polygons"][0]["inners"]),1)
            self.assertEqual(len(r["polygons"][0]["inners"][0]),5)
            self.assertEqual(elements["way",106]["tags"],{"waterway":"riverbank"})
            self.assertEqual(elements["way",104]["geometry"][0],{"lon":139.86,"lat":35.78444})
            self.assertEqual(report["legacy_filter_elements"],1)
            self.assertEqual(report["added_elements"],3)
            self.assertGreater(report["added_json_bytes"],0)

if __name__ == "__main__":
    unittest.main()
