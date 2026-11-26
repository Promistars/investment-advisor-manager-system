from __future__ import annotations

from datetime import datetime
from secrets import token_urlsafe

import pandas as pd

import db_manager as db
import portfolio_engine as pe
from app.core.security import hash_password

DEMO_USERNAME = "__iams_demo__"
DEMO_DISPLAY_NAME = "参观用户"
DEMO_ACCOUNT = "示例稳健账户"
DEMO_HOUSE_ACCOUNT = "示例稳健账户_本家"


def is_demo_user(username: str | None) -> bool:
    return username == DEMO_USERNAME


def ensure_demo_user() -> None:
    """Seed the read-only demo when its sample accounts have no trades."""
    if db.get_account_id(DEMO_USERNAME, DEMO_ACCOUNT) and not db.get_trades(DEMO_USERNAME, DEMO_ACCOUNT).empty:
        return
    managed_rows = [
        {"日期": "2025-01-02", "操作类型": "转入本金", "标的": "", "数量(股)": None, "成交单价(¥)": None, "实际结算总金额(¥)": 50000.00, "手续费(¥)": 0, "印花税(¥)": 0, "过户费(¥)": 0},
        {"日期": "2025-01-03", "操作类型": "买入股票", "标的": "中国平安", "数量(股)": 500, "成交单价(¥)": 44.80, "实际结算总金额(¥)": 22406.72, "手续费(¥)": 6.50, "印花税(¥)": 0, "过户费(¥)": 0.22},
        {"日期": "2025-03-18", "操作类型": "买入股票", "标的": "邮储银行", "数量(股)": 1000, "成交单价(¥)": 5.25, "实际结算总金额(¥)": 5256.05, "手续费(¥)": 6.00, "印花税(¥)": 0, "过户费(¥)": 0.05},
        {"日期": "2025-06-27", "操作类型": "红利入账", "标的": "中国平安", "数量(股)": 500, "成交单价(¥)": 1.62, "实际结算总金额(¥)": 810.00, "手续费(¥)": 0, "印花税(¥)": 0, "过户费(¥)": 0},
        {"日期": "2025-08-29", "操作类型": "买入股票", "标的": "邮储银行", "数量(股)": 600, "成交单价(¥)": 6.05, "实际结算总金额(¥)": 3636.04, "手续费(¥)": 6.00, "印花税(¥)": 0, "过户费(¥)": 0.04},
        {"日期": "2025-10-23", "操作类型": "红利入账", "标的": "中国平安", "数量(股)": 500, "成交单价(¥)": 0.95, "实际结算总金额(¥)": 475.00, "手续费(¥)": 0, "印花税(¥)": 0, "过户费(¥)": 0},
        {"日期": "2025-12-08", "操作类型": "卖出股票", "标的": "邮储银行", "数量(股)": 300, "成交单价(¥)": 5.56, "实际结算总金额(¥)": 1660.31, "手续费(¥)": 5.00, "印花税(¥)": 1.67, "过户费(¥)": 0.02},
        {"日期": "2026-01-13", "操作类型": "买入股票", "标的": "邮储银行", "数量(股)": 300, "成交单价(¥)": 5.34, "实际结算总金额(¥)": 1607.02, "手续费(¥)": 5.00, "印花税(¥)": 0, "过户费(¥)": 0.02},
        {"日期": "2026-06-09", "操作类型": "红利入账", "标的": "中国平安", "数量(股)": 500, "成交单价(¥)": 1.75, "实际结算总金额(¥)": 875.00, "手续费(¥)": 0, "印花税(¥)": 0, "过户费(¥)": 0},
        {"日期": "2026-06-23", "操作类型": "股息红利差异扣税", "标的": "邮储银行", "数量(股)": 0, "成交单价(¥)": 0, "实际结算总金额(¥)": 13.53, "手续费(¥)": 0, "印花税(¥)": 0, "过户费(¥)": 0},
        {"日期": "2026-06-23", "操作类型": "买入股票", "标的": "邮储银行", "数量(股)": 400, "成交单价(¥)": 5.09, "实际结算总金额(¥)": 2041.02, "手续费(¥)": 5.00, "印花税(¥)": 0, "过户费(¥)": 0.02},
    ]
    house_rows = [
        {"日期": "2025-01-02", "操作类型": "转入本金", "标的": "", "数量(股)": None, "成交单价(¥)": None, "实际结算总金额(¥)": 20000.00, "手续费(¥)": 0, "印花税(¥)": 0, "过户费(¥)": 0},
        {"日期": "2025-01-03", "操作类型": "买入股票", "标的": "中国平安", "数量(股)": 200, "成交单价(¥)": 44.80, "实际结算总金额(¥)": 8963.09, "手续费(¥)": 3.00, "印花税(¥)": 0, "过户费(¥)": 0.09},
        {"日期": "2025-03-18", "操作类型": "买入股票", "标的": "邮储银行", "数量(股)": 800, "成交单价(¥)": 5.25, "实际结算总金额(¥)": 4205.04, "手续费(¥)": 5.00, "印花税(¥)": 0, "过户费(¥)": 0.04},
        {"日期": "2025-06-27", "操作类型": "红利入账", "标的": "中国平安", "数量(股)": 200, "成交单价(¥)": 1.62, "实际结算总金额(¥)": 324.00, "手续费(¥)": 0, "印花税(¥)": 0, "过户费(¥)": 0},
        {"日期": "2026-06-09", "操作类型": "红利入账", "标的": "中国平安", "数量(股)": 200, "成交单价(¥)": 1.75, "实际结算总金额(¥)": 350.00, "手续费(¥)": 0, "印花税(¥)": 0, "过户费(¥)": 0},
    ]

    with db.get_conn() as conn:
        cur = conn.cursor()
        cur.execute(
            "INSERT OR IGNORE INTO users (username, password, password_hash) VALUES (?, '', ?)",
            (DEMO_USERNAME, hash_password(token_urlsafe(32))),
        )
        user_id = cur.execute("SELECT id FROM users WHERE username=?", (DEMO_USERNAME,)).fetchone()[0]
        now = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        cur.execute(
            "INSERT OR IGNORE INTO accounts (user_id, account_name, last_accessed, account_kind) VALUES (?, ?, ?, 'managed')",
            (user_id, DEMO_ACCOUNT, now),
        )
        managed_id = cur.execute(
            "SELECT id FROM accounts WHERE user_id=? AND account_name=?",
            (user_id, DEMO_ACCOUNT),
        ).fetchone()[0]
        cur.execute(
            """
            INSERT OR IGNORE INTO accounts
                (user_id, account_name, last_accessed, account_kind, parent_account_id)
            VALUES (?, ?, ?, 'house', ?)
            """,
            (user_id, DEMO_HOUSE_ACCOUNT, now, managed_id),
        )
        cur.execute(
            "UPDATE accounts SET account_kind='managed', parent_account_id=NULL, last_accessed=? WHERE id=?",
            (now, managed_id),
        )
        cur.execute(
            "UPDATE accounts SET account_kind='house', parent_account_id=?, last_accessed=? WHERE user_id=? AND account_name=?",
            (managed_id, now, user_id, DEMO_HOUSE_ACCOUNT),
        )
        conn.commit()

    db.save_trades(DEMO_USERNAME, DEMO_ACCOUNT, pd.DataFrame(managed_rows))
    db.save_trades(DEMO_USERNAME, DEMO_HOUSE_ACCOUNT, pd.DataFrame(house_rows))
    pe.save_acc_start_date(DEMO_USERNAME, DEMO_ACCOUNT, datetime(2025, 1, 2).date())
    pe.save_acc_start_date(DEMO_USERNAME, DEMO_HOUSE_ACCOUNT, datetime(2025, 1, 2).date())
    db.save_commentary(
        DEMO_USERNAME,
        DEMO_ACCOUNT,
        "2026年05月-月报",
        "<p>这是参观版示例寄语：本期组合保持稳健配置，重点观察银行与保险板块的现金流贡献。</p>",
    )
