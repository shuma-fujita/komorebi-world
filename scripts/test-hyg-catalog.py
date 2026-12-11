import importlib.util
import unittest
from pathlib import Path
spec = importlib.util.spec_from_file_location("hyg", Path(__file__).with_name("build-hyg-catalog.py"))
hyg = importlib.util.module_from_spec(spec)
spec.loader.exec_module(hyg)

class CatalogTest(unittest.TestCase):
    def test_filter_units_missing_color_and_order(self):
        raw = b"id,proper,ra,dec,mag,ci\n0,Sol,0,0,-26,0.65\n2,,12,-30,6,\n1,,6,45,-1,0.2\n3,,1,1,6.1,0.5\n"
        result = hyg.convert(raw)
        self.assertEqual(result["stars"], [["HYG:1",90,45,-1,0.2],["HYG:2",180,-30,6,None]])
        self.assertEqual(result["license"], hyg.LICENSE)
        self.assertEqual(len(result["sourceSha256"]),64)
    def test_duplicate(self):
        raw = b"id,proper,ra,dec,mag,ci\n1,,1,1,1,0\n1,,2,2,2,0\n"
        with self.assertRaises(ValueError):
            hyg.convert(raw)

if __name__ == "__main__":
    unittest.main()
