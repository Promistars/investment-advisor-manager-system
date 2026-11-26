import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch

import pandas as pd

import portfolio_engine as pe


class MarketPriceCompatibilityTest(unittest.TestCase):
    def test_valuations_across_historical_and_incremental_price_formats(self):
        cases = [
            ("legacy", {"示例股票不复权收盘价": [10.0, 12.0]}, [100.0, 104.0]),
            ("incremental", {"raw_close": [10.0, 12.0]}, [100.0, 104.0]),
            ("mixed", {"示例股票不复权收盘价": [10.0, None], "raw_close": [None, 12.0]}, [100.0, 104.0]),
            ("overlap", {"示例股票不复权收盘价": [9.0, 10.0], "raw_close": [10.0, 12.0]}, [100.0, 104.0]),
            ("adjusted_only", {}, [90.0, 92.0]),
        ]
        for name, raw_prices, expected_assets in cases:
            with self.subTest(format=name), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                stocks = root / "stocks"
                indices = root / "indices"
                stocks.mkdir()
                indices.mkdir()
                dates = ["2026-01-05", "2026-01-06"]
                pd.DataFrame({"日期": dates, "上证指数收盘价": [3000.0, 3010.0]}).to_csv(indices / "上证指数.csv", index=False)
                pd.DataFrame({"日期": dates, "示例股票收盘价": [5.0, 6.0], **raw_prices}).to_csv(stocks / "示例股票.csv", index=False)
                trades = pd.DataFrame([
                    {"日期": dates[0], "操作类型": "转入本金", "标的": "", "数量(股)": 0.0, "成交单价(¥)": 0.0, "实际结算总金额(¥)": 100.0},
                    {"日期": dates[0], "操作类型": "买入股票", "标的": "示例股票", "数量(股)": 2.0, "成交单价(¥)": 10.0, "实际结算总金额(¥)": 20.0},
                ])
                with patch.multiple(pe, DATA_DIR=str(stocks), INDEX_DIR=str(indices)):
                    market = pe.load_portfolio_df(["示例股票.csv"], {"示例股票.csv": "示例股票"})
                self.assertTrue(market.columns.is_unique)
                simulation = pe.run_simulation(market, ["示例股票"], {}, date(2026, 1, 5), trades)
                self.assertEqual(simulation["总持仓市值"].tolist(), expected_assets)
                snapshot = pe.snapshot_from_admin_df(simulation)
                self.assertEqual(snapshot.total_asset, expected_assets[-1])
                self.assertEqual(snapshot.cash, 80.0)


if __name__ == "__main__":
    unittest.main()
