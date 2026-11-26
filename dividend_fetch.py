"""Implemented A-share distributions, normalized to per-ten-share rates."""
from pathlib import Path
from tempfile import NamedTemporaryFile

import akshare as ak
import numpy as np
import pandas as pd

RATES = {"派息比例": "每10股派息", "送股比例": "每10股送股", "转增比例": "每10股转增"}
DATES = {"除权日": "日期", "股权登记日": "股权登记日", "派息日": "派息日"}
COLUMNS = ["日期", *RATES.values(), "股权登记日", "派息日"]


def fetch_distributions(code, previous):
    raw = ak.stock_dividend_cninfo(symbol=code.split(".")[1])
    if raw.empty:
        raise ValueError("巨潮未返回实施方案，保留已有数据")
    df = raw.loc[:, [*DATES, *RATES]].rename(columns={**DATES, **RATES}).copy()
    for col in DATES.values():
        df[col] = pd.to_datetime(df[col], errors="raise").dt.strftime("%Y-%m-%d")
    for col in RATES.values():
        df[col] = pd.to_numeric(df[col], errors="raise").fillna(0)
        if not np.isfinite(df[col]).all() or (df[col] < 0).any():
            raise ValueError("无效分配比例：" + col)
    df = df.loc[(df["日期"] >= "2023-01-01") & df[list(RATES.values())].gt(0).any(axis=1), COLUMNS].drop_duplicates()
    if df["日期"].duplicated().any():
        raise ValueError("同一除权日存在不同分配记录，保留已有数据")
    if df["股权登记日"].isna().any() or (df["股权登记日"] >= df["日期"]).any():
        raise ValueError("股权登记日缺失或与除权日矛盾")
    cash = df[df["每10股派息"] > 0]
    if cash["派息日"].isna().any() or (cash["派息日"] < cash["股权登记日"]).any():
        raise ValueError("现金派息日期不完整")
    if previous is not None and not set(previous["日期"]).issubset(df["日期"]):
        raise ValueError("来源缺少已收录的历史除权日，保留已有数据")
    return df.sort_values("日期").reset_index(drop=True)


def save_distributions(name, code, directory):
    path = Path(directory) / (name + "_分红.csv")
    previous = pd.read_csv(path) if path.exists() else None
    fresh = fetch_distributions(code, previous)
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as f:
        tmp = Path(f.name)
    try:
        fresh.to_csv(tmp, index=False, encoding="utf-8-sig")
        tmp.replace(path)
    finally:
        tmp.unlink(missing_ok=True)
