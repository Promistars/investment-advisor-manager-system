from datetime import date
import unittest
from unittest.mock import patch

import pandas as pd

import dividend_fetch
import portfolio_engine as pe


class DividendRefreshTests(unittest.TestCase):
    def test_eligibility_payment_date_and_manual_override(self):
        days = pd.date_range("2026-01-05", periods=5)
        market = pd.DataFrame({"日期": days, "甲收盘价": 10, "乙收盘价": 10})
        def event(i, kind, asset, qty, amount):
            return {"日期": days[i], "操作类型": kind, "标的": asset, "数量(股)": qty,
                    "成交单价(¥)": 10, "实际结算总金额(¥)": amount}
        trades = pd.DataFrame([event(0,"转入本金","",0,4000), event(0,"买入股票","甲",100,1000),
                               event(0,"买入股票","乙",100,1000), event(1,"红利入账","甲",0,19),
                               event(2,"卖出股票","乙",100,1000), event(2,"利息归本","",0,.1),
                               event(3,"股息红利差异扣税","甲",0,1)])
        entry = {"股权登记日": days[1].date(), "日期": days[2].date(), "派息日": days[4].date(),
                 "每10股派息": 2.0, "每10股送股": 0., "每10股转增": 0.}
        second = dict(entry, 股权登记日=days[3].date(), 日期=days[4].date(), 每10股派息=1.)
        book = {"甲": pd.DataFrame([entry,second]), "乙": pd.DataFrame([entry])}
        events = []
        pe.run_simulation(market, list(book), book, days[0].date(), trades, activity_events=events)
        self.assertEqual([e for e in events if e[1] == "红利入账"],
                         [(days[1].date(),"红利入账","甲",19.), (days[4].date(),"红利入账","甲",10.),
                          (days[4].date(),"红利入账","乙",20.)])

    def test_reject_incomplete_source(self):
        with patch.object(dividend_fetch.ak, "stock_dividend_cninfo", return_value=pd.DataFrame()):
            with self.assertRaises(ValueError):
                dividend_fetch.fetch_distributions("sh.601318", None)
