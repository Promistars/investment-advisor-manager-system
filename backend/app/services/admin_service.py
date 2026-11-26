"""Admin-only analytics payloads (holdings, timeline, statement)."""
from __future__ import annotations

import json
import sys
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[3]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import db_manager as db
import portfolio_engine as pe
from app.services.analytics_service import build_admin_df, compute_dashboard

BENCHMARK = pe.BENCHMARK_NAME


def _stock_codes() -> dict[str, str]:
    path = ROOT / "stock_config.json"
    try:
        with path.open(encoding="utf-8") as f:
            return {name: code.split(".")[-1] for code, name in json.load(f).items()}
    except (OSError, json.JSONDecodeError):
        return {}


def suggested_price(admin_df: pd.DataFrame, asset: str, on_date: date) -> float:
    past = admin_df[admin_df["日期"].dt.date <= on_date]
    if past.empty or not asset:
        return 0.0
    raw_col = f"{asset}不复权收盘价"
    normal_col = f"{asset}收盘价"
    row = past.iloc[-1]
    if raw_col in past.columns and pd.notna(row.get(raw_col)):
        return float(row[raw_col])
    if normal_col in past.columns and pd.notna(row.get(normal_col)):
        return float(row[normal_col])
    return 0.0


def holdings_allocation(admin_df: pd.DataFrame, stock_names: list[str]) -> list[dict[str, Any]]:
    if admin_df.empty:
        return []
    latest = admin_df.iloc[-1]
    codes = _stock_codes()
    snap_cash = max(float(latest["账户可用现金"]), 0.0)
    items: list[dict[str, Any]] = [{"name": "可用现金", "value": snap_cash, "shares": 0.0}]
    for asset in stock_names:
        qty = float(latest.get(f"{asset}_持仓", 0) or 0)
        if qty > 0:
            raw_col = f"{asset}不复权收盘价"
            price = float(latest.get(raw_col, latest.get(f"{asset}收盘价", 0)) or 0)
            cost_price = float(latest.get(f"{asset}_成本价", 0) or 0)
            market_value = qty * price
            position_pnl = market_value - qty * cost_price
            basis_cents = Decimal(str(qty * cost_price)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            display_cost = (basis_cents / Decimal(str(qty))).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
            items.append({
                "name": asset,
                "code": codes.get(asset, ""),
                "value": market_value,
                "shares": qty,
                "current_price": round(price, 3),
                "cost_price": float(display_cost),
                "position_pnl": round(position_pnl, 2),
                "position_pnl_pct": round((position_pnl / (qty * cost_price) * 100) if cost_price > 0 else 0, 2),
            })
    total = sum(i["value"] for i in items)
    for i in items:
        i["pct"] = round((i["value"] / total * 100) if total > 0 else 0, 2)
        i["value"] = round(i["value"], 2)
    return [i for i in items if i["value"] > 0]


def holding_history(frame: pd.DataFrame, stock_names: list[str], events: list) -> list[dict]:
    """Build one return series per uninterrupted end-of-day position."""
    from collections import defaultdict

    by_asset_day = defaultdict(list)
    for day, kind, asset, amount in events:
        by_asset_day[asset, day].append((kind, amount))

    periods = []
    dates = frame["日期"].dt.date.tolist()
    for asset in stock_names:
        raw = f"{asset}不复权收盘价"
        prices = frame[raw if raw in frame else f"{asset}收盘价"]
        quantities = frame[f"{asset}_持仓"]
        daily = []
        last_period = None
        for day, qty, price in zip(dates, quantities, prices):
            flow = peak = dividend = tax = 0.0
            bought = False
            for kind, amount in by_asset_day.get((asset, day), ()):
                if kind == "买入股票":
                    bought = True
                    flow += amount
                    peak = max(peak, flow)
                elif kind == "卖出股票":
                    flow -= amount
                elif kind == "红利入账":
                    dividend += amount
                elif kind == "股息红利差异扣税":
                    tax += amount
            if not daily and not (qty or bought):
                if last_period is not None and (dividend or tax):
                    last_period["pnl"] = round(last_period["pnl"] + dividend - tax, 2)
                continue
            if not daily:
                start = day
                principal = cash_income = 0.0
            principal += flow
            cash_income += dividend - tax
            equity = qty * price + cash_income
            daily.append((equity, principal, peak, dividend, tax, 0.0))
            if qty and day != dates[-1]:
                continue
            sleeve = pd.DataFrame(daily, columns=[
                "总持仓市值", "累计净本金", "广义净入金", "当日现金分红", "当日红利补税", "当日利息归本",
            ])
            metrics = pe.enrich_admin_metrics(sleeve)
            last_period = dict(name=asset, start=start.isoformat(), end=day.isoformat(),
                               open=bool(qty), pnl=round(float(equity - principal), 2),
                               return_pct=round(float(metrics["精确组合净值"].iloc[-1] - 1) * 100, 2))
            periods.append(last_period)
            daily = []
    return sorted(periods, key=lambda period: (period["end"], period["start"]), reverse=True)


def admin_timeline(admin_df: pd.DataFrame, events: list) -> dict[str, Any]:
    series = admin_df[["日期", "总持仓市值", "累计净本金"]].copy()
    series["日期"] = pd.to_datetime(series["日期"]).dt.strftime("%Y-%m-%d")
    asset_line = series.replace({np.nan: None}).to_dict(orient="records")

    markers: list[dict[str, Any]] = []
    marker_styles = {
        "红利入账": {"color": "#9a6700", "name": "分红"},
        "送转股": {"color": "#946200", "name": "送转"},
        "买入股票": {"color": "#ad2828", "name": "买入"},
        "卖出股票": {"color": "#087455", "name": "卖出"},
        "转入本金": {"color": "#34659b", "name": "注资"},
        "提取现金": {"color": "#78716c", "name": "赎回"},
        "内部转入": {"color": "#0284c7", "name": "内部转入"},
        "内部转出": {"color": "#0f766e", "name": "内部转出"},
        "提取管理费(内扣)": {"color": "#9333ea", "name": "内扣结账"},
        "结账重置(外付)": {"color": "#9333ea", "name": "外付结账"},
    }
    values = dict(zip(series["日期"], series["总持仓市值"]))
    for day, kind, asset, amount in events:
        date_key = day.isoformat()
        style = marker_styles.get(kind, {"name": kind, "color": "#57534e"})
        markers.append({
            "date": date_key, "type": kind, "label": style["name"], "color": style["color"],
            "asset": asset, "y": float(values[date_key]), "amount": float(amount),
        })
    return {"series": asset_line, "markers": markers}


def full_statement(admin_df: pd.DataFrame, stock_names: list[str]) -> list[dict[str, Any]]:
    ever_held = [a for a in stock_names if f"{a}_持仓" in admin_df.columns and admin_df[f"{a}_持仓"].max() > 0]
    cols = ["日期", "总持仓市值", "累计净本金", "账户可用现金", "精确组合净值", f"{BENCHMARK}收盘价"]
    show = admin_df.copy()
    for asset in ever_held:
        is_holding = (show[f"{asset}_持仓"] > 0) | (show[f"{asset}_持仓"].shift(1) > 0)
        show[f"{asset}收盘价"] = np.where(is_holding, show[f"{asset}收盘价"], np.nan)
        cols.append(f"{asset}收盘价")
    out = show[cols].copy()
    out["日期"] = pd.to_datetime(out["日期"]).dt.strftime("%Y-%m-%d")
    out = out.iloc[::-1]
    return out.replace({np.nan: None}).to_dict(orient="records")


def report_period_names() -> dict[str, str]:
    from datetime import datetime, timedelta

    today = datetime.now().date()
    last_month = today.replace(day=1) - timedelta(days=1)
    rep_month = f"{last_month.strftime('%Y年%m月')}-月报"
    pq = ((today.month - 1) // 3 + 1) - 1
    pq_yr = today.year if pq > 0 else today.year - 1
    pq = pq if pq > 0 else 4
    rep_quarter = f"{pq_yr}年Q{pq}-季报"
    rep_year = f"{today.year - 1}年-年报"
    return {"monthly": rep_month, "quarterly": rep_quarter, "yearly": rep_year}


def find_invalid_trade_indices(username: str, account: str) -> list[int]:
    invalid: list[int] = []

    def _collect(txn: dict) -> None:
        idx = txn.get("idx")
        if idx is not None:
            invalid.append(int(idx))

    try:
        fp = pe.compute_market_fingerprint()
        ctx = pe.get_market_context(fp)
        trades = db.get_trades(username, account)
        start = pe.get_acc_start_date(username, account, ctx.global_min_date)
        pe.run_simulation(
            ctx.portfolio_df,
            ctx.stock_names,
            ctx.dividend_book,
            start,
            trades,
            include_row_index=True,
            on_invalid_txn=_collect,
        )
    except (FileNotFoundError, ValueError, OSError):
        return []
    return invalid


def build_admin_bundle(
    username: str,
    account: str,
    *,
    view: str = "monthly",
    custom_start: date | None = None,
    custom_end: date | None = None,
) -> dict[str, Any]:
    events: list = []
    admin_df, account_start, global_max, stock_names = build_admin_df(username, account, activity_events=events)
    trades = db.get_trades(username, account)
    latest = admin_df.iloc[-1]
    snap_date = pd.Timestamp(latest["日期"]).strftime("%Y-%m-%d")
    snap_d = pd.Timestamp(latest["日期"]).date()

    engine_principal = pe.net_principal_on_date(admin_df, snap_d)
    ledger_net, ledger_in, ledger_out = pe.ledger_net_principal(trades, account_start, snap_d)
    total_asset = round(float(latest["总持仓市值"]), 2)
    holdings = holdings_allocation(admin_df, stock_names)
    cash_item = next((h for h in holdings if h["name"] == "可用现金"), None)
    cash_pct = float(cash_item["pct"]) if cash_item else 0.0
    stock_positions = [h for h in holdings if h["name"] != "可用现金"]
    nav = float(latest["精确组合净值"])

    dashboard = compute_dashboard(
        username,
        account,
        view=view,  # type: ignore[arg-type]
        client_mode=False,
        custom_start=custom_start,
        custom_end=custom_end,
        include_admin=True,
    )

    from app.services.account_config import get_last_type

    return {
        **dashboard,
        "admin": {
            "snap_date": snap_date,
            "cash": round(float(latest["账户可用现金"]), 2),
            "fees": round(float(latest["累计税费"]), 2),
            "commission": round(float(latest.get("累计手续费", 0)), 2),
            "stamp_tax": round(float(latest.get("累计印花税", 0)), 2),
            "transfer_fee": round(float(latest.get("累计过户费", 0)), 2),
            "engine_principal": round(float(engine_principal), 2),
            "ledger_net": round(float(ledger_net), 2),
            "ledger_in": round(float(ledger_in), 2),
            "ledger_out": round(float(ledger_out), 2),
            "principal_mismatch": abs(float(engine_principal) - float(ledger_net)) > 0.02,
            "account_start": account_start.isoformat(),
            "global_min_date": pe.get_market_context(pe.compute_market_fingerprint()).global_min_date.isoformat(),
            "global_max_date": global_max.isoformat(),
            "stock_names": stock_names,
            "last_trade_type": get_last_type(username, account),
            "holdings": holdings,
            "holding_history": holding_history(admin_df, stock_names, events),
            "total_asset": total_asset,
            "unrealized_pnl": round(total_asset - float(engine_principal), 2),
            "return_pct": round((nav - 1) * 100, 2),
            "position_count": len(stock_positions),
            "cash_pct": round(cash_pct, 2),
            "stock_pct": round(100.0 - cash_pct, 2),
            "nav": round(nav, 4),
            "trade_count": len(trades),
            "timeline": admin_timeline(admin_df, events),
            "statement": full_statement(admin_df, stock_names),
            "report_periods": report_period_names(),
            "invalid_trade_indices": find_invalid_trade_indices(username, account),
        },
    }
