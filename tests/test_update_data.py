"""Parser tests: the all-years page must yield each year's OWN average,
never the newest year's (~$56k) for every year. Run: python3 -m unittest"""
import importlib.util, pathlib, unittest
spec = importlib.util.spec_from_file_location(
    "u", pathlib.Path(__file__).parent.parent / "scripts" / "update_data.py")
u = importlib.util.module_from_spec(spec); spec.loader.exec_module(u)

PAGE = """<html><body>
<p>The average price for a used RAM 2500 is $55,969 based on current listings.</p>
<table><tr><td>2018</td><td>$30,924</td><td>$30,924 - $33,514</td></tr>
<tr><td>2015</td><td>$26,046</td><td>$25,309 - $27,375</td></tr>
<tr><td>2014</td><td>$23,499</td><td>$23,499 - $26,160</td></tr></table>
<p>Model Year: 2017, Current Avg. Price: $28,392, Year-Over-Year Change: -8.09%</p>
</body></html>"""

class YearRows(unittest.TestCase):
    def test_each_year_gets_its_own_row(self):
        self.assertEqual(u.parse_average_price(PAGE, "2018"), 30924)
        self.assertEqual(u.parse_average_price(PAGE, "2015"), 26046)
        self.assertEqual(u.parse_average_price(PAGE, "2014"), 23499)
        self.assertEqual(u.parse_average_price(PAGE, "2017"), 28392)
    def test_missing_year_is_none_not_newest(self):
        self.assertIsNone(u.parse_average_price(PAGE, "2013"))
    def test_generic_fallback_only_without_year(self):
        self.assertEqual(u.parse_average_price(PAGE), 55969)

if __name__ == "__main__":
    unittest.main()
