import unittest
from datetime import date
import pandas as pd
import portfolio_engine as pe
import db_manager as db

class EastmoneyReturnTest(unittest.TestCase):
    def test_transfer_order_and_daily_compounding(self):
        dates = ['2026-01-05', '2026-01-06', '2026-01-07']
        market = pd.DataFrame({'日期':pd.to_datetime(dates), '甲收盘价':[10, 13, 12]})
        for transfers, peak in [([('转入本金',50),('提取现金',50)],50),
                                ([('提取现金',50),('转入本金',50)],0)]:
            entries = [(dates[0],'转入本金',100),(dates[0],'利息归本',10)]
            entries.extend((dates[1],kind,value) for kind,value in transfers)
            entries.extend([(dates[1],'利息归本',16),(dates[2],'股息红利差异扣税',12.6)])
            trades = pd.DataFrame(entries,columns=['日期','操作类型','实际结算总金额(¥)']).assign(标的='').reindex(columns=db.TRADE_COLUMNS)
            trades.loc[len(trades)] = { '日期':dates[0], '操作类型':'买入股票', '标的':'甲', '数量(股)':5, '成交单价(¥)':10, '实际结算总金额(¥)':50 }
            trades.loc[len(trades)] = { '日期':dates[1], '操作类型':'红利入账', '标的':'甲', '实际结算总金额(¥)':4 }
            frame = pe.run_simulation(market, ['甲'], {}, date.fromisoformat(dates[0]), trades)
            self.assertEqual(frame['广义净入金'].tolist(), [100,peak,0])
            snap = pe.snapshot_from_admin_df(frame)
            expected = [0, round(15/(110+peak)*100, 2), round((-5+4)/141*100, 2)]
            self.assertEqual(pe.enrich_admin_metrics(frame)['账户当日收益率'].tolist(), expected)
            self.assertAlmostEqual(snap.pnl_pct, ((1+expected[1]/100)*(1+expected[2]/100)-1)*100)
            self.assertAlmostEqual(snap.total_asset, 127.4)
