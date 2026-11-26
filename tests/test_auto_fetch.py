from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch

import pandas as pd

import auto_fetch as af


class AutoFetchRecoveryTest(unittest.TestCase):
    def test_same_name_indices_keep_both_exchange_histories(self):
        catalog = af.index_catalog([
            {'代码': 'sz399241', '名称': '地产指数'},
            {'代码': 'sh000006', '名称': '地产指数'},
            {'代码': 'sh000001', '名称': '上证指数'},
        ])
        self.assertEqual(len({row['filename'] for row in catalog}), 3)
        self.assertEqual(next(row['filename'] for row in catalog if row['code'] == 'sh000001'), '上证指数.csv')

    def test_refresh_keeps_legacy_raw_prices_and_fundamentals(self):
        existing = pd.DataFrame({
            '日期': ['2026-01-05', '2026-01-06'], '示例收盘价': [5.0, 6.0],
            '示例不复权收盘价': [10.0, None], 'raw_close': [None, 12.0],
            '市盈率(PE)': [20.0, 21.0],
        })
        fresh = pd.DataFrame({
            '日期': ['2026-01-06', '2026-01-07'], '示例收盘价': [7.0, 8.0],
            '示例不复权收盘价': [14.0, 16.0], '市盈率(PE)': [None, None],
        })
        merged = af.merge_prices(existing, fresh, '示例', stock=True)
        self.assertTrue(merged.columns.is_unique)
        self.assertTrue(merged['日期'].is_unique)
        self.assertNotIn('raw_close', merged)
        self.assertEqual(merged['示例不复权收盘价'].tolist(), [10.0, 14.0, 16.0])
        self.assertEqual(merged['市盈率(PE)'].iloc[:2].tolist(), [20.0, 21.0])
        self.assertLess(list(merged.columns).index('示例收盘价'), list(merged.columns).index('示例不复权收盘价'))

    def test_failed_csv_write_preserves_original(self):
        class BrokenFrame:
            def to_csv(self, path, **kwargs):
                path.write_text('incomplete data')
                raise OSError('interrupted write')
        with tempfile.TemporaryDirectory() as directory, patch.object(af, 'ROOT', Path(directory)):
            root = Path(directory)
            destination = root / 'financial_data/test.csv'
            destination.parent.mkdir()
            destination.write_text('original data')
            with self.assertRaises(OSError):
                af.publish_csv(BrokenFrame(), destination, root / 'backup')
            self.assertEqual(destination.read_text(), 'original data')
            self.assertEqual((root / 'backup/financial_data/test.csv').read_text(), 'original data')
            self.assertEqual(list(destination.parent.glob('*.tmp')), [])

    def test_hung_source_is_terminated_without_blocking_next_task(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            script = root / 'hung_source.py'
            script.write_text('import time\ntime.sleep(30)\n')
            started = time.monotonic()
            with patch.object(af, 'ROOT', root), patch.object(af, '__file__', str(script)):
                result = af.run_isolated({'kind': 'index', 'code': 'sh000001'}, root, timeout=0.2)
            self.assertEqual(result['state'], 'failed')
            self.assertIn('timeout', result['error'])
            self.assertLess(time.monotonic() - started, 5)

    def test_empty_market_file_is_never_treated_as_current(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / 'empty.csv'
            path.write_text('日期,收盘价\n')
            self.assertEqual(af.last_date(path), '')


if __name__ == '__main__':
    unittest.main()
