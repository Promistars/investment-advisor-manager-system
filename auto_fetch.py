"""Bounded market-data refresh and Asia/Shanghai weekday scheduling."""
from __future__ import annotations

import argparse
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
import fcntl
import json
import math
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import subprocess
import sys
import tempfile
import time
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent
TZ = ZoneInfo('Asia/Shanghai')
CACHE = ROOT / '.cache' / 'auto_fetch'
START_DATE = '2023-01-01'
BENCHMARK = {'code': 'sh000001', 'name': '上证指数', 'filename': '上证指数.csv'}


def now() -> str:
    return datetime.now(TZ).isoformat(timespec='seconds')


def log(message: str) -> None:
    print(f'[{now()}] {message}', flush=True)


def atomic_json(path: Path, value: dict | list) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    temporary.replace(path)


def safe_name(name: str) -> str:
    return re.sub(r'[/\\:*?"<>|]', '_', name).strip().strip('.') or 'index'


def index_catalog(records: list[dict]) -> list[dict]:
    result = []
    seen = set()
    names = set()
    for row in sorted(records, key=lambda item: str(item['代码'])):
        code, name = str(row['代码']), str(row['名称']).strip()
        if not re.fullmatch(r'(sh|sz)\d{6}', code) or not name or code in seen:
            continue
        stem = safe_name(name)
        filename = (stem if stem not in names else f'{stem}_{code}') + '.csv'
        seen.add(code)
        names.add(stem)
        result.append({'code': code, 'name': name, 'filename': filename})
    if not any(row['code'] == BENCHMARK['code'] for row in result):
        result.insert(0, BENCHMARK.copy())
    return result


def normalize_prices(frame, name: str, *, stock: bool):
    import pandas as pd
    frame = frame.copy()
    frame['日期'] = pd.to_datetime(frame['日期'], errors='coerce')
    frame = frame.dropna(subset=['日期'])
    frame = frame[frame['日期'] >= pd.Timestamp(START_DATE)]
    frame['日期'] = frame['日期'].dt.strftime('%Y-%m-%d')
    close = f'{name}收盘价'
    frame[close] = pd.to_numeric(frame[close], errors='coerce')
    if stock:
        raw = f'{name}不复权收盘价'
        if 'raw_close' in frame:
            prices = pd.to_numeric(frame['raw_close'], errors='coerce')
            if raw in frame:
                prices = prices.combine_first(pd.to_numeric(frame[raw], errors='coerce'))
            frame[raw] = prices
            frame = frame.drop(columns='raw_close')
        if raw in frame:
            frame[raw] = pd.to_numeric(frame[raw], errors='coerce')
    return frame.sort_values('日期').drop_duplicates('日期', keep='last').reset_index(drop=True)


def merge_prices(existing, fresh, name: str, *, stock: bool):
    import pandas as pd
    fresh = normalize_prices(fresh, name, stock=stock)
    if fresh.empty or not fresh.columns.is_unique:
        raise ValueError('Price source returned empty or duplicate data')
    required = [f'{name}收盘价']
    if stock:
        required.append(f'{name}不复权收盘价')
    for column in required:
        values = pd.to_numeric(fresh[column], errors='coerce')
        if not values.map(lambda value: pd.notna(value) and math.isfinite(value) and value > 0).all():
            raise ValueError(f'Price source contains missing or invalid {column}')
    if existing is not None and not existing.empty:
        existing = normalize_prices(existing, name, stock=stock)
        if fresh['日期'].max() < existing['日期'].max():
            raise ValueError('Source is older than the saved market history')
        columns = list(dict.fromkeys([*existing.columns, *fresh.columns]))
        combined = fresh.set_index('日期').combine_first(existing.set_index('日期')).sort_index().reset_index()
        combined = combined[columns]
    else:
        combined = fresh
    # The discovery code expects the adjusted-price header before the raw header.
    first = ['日期', f'{name}收盘价']
    if stock:
        first.append(f'{name}不复权收盘价')
    return combined[first + [column for column in combined.columns if column not in first]]


def publish_csv(frame, destination: Path, backup: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    saved = backup / destination.relative_to(ROOT)
    if destination.exists() and not saved.exists():
        saved.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(destination, saved)
    handle, name = tempfile.mkstemp(prefix='.' + destination.name, suffix='.tmp', dir=destination.parent)
    os.close(handle)
    temporary = Path(name)
    try:
        frame.to_csv(temporary, index=False, encoding='utf-8-sig')
        temporary.replace(destination)
    finally:
        temporary.unlink(missing_ok=True)


def worker(job: dict) -> dict:
    os.chdir(ROOT)
    from iams_network import apply_project_network_env
    apply_project_network_env()
    socket.setdefaulttimeout(12)
    import requests
    original_request = requests.sessions.Session.request
    def bounded_request(self, method, url, **kwargs):
        if kwargs.get('timeout') is None:
            kwargs['timeout'] = (5, 12)
        return original_request(self, method, url, **kwargs)
    requests.sessions.Session.request = bounded_request
    import akshare as ak
    import pandas as pd
    kind, name = job['kind'], job.get('name', '')
    backup = Path(job['backup'])
    if kind == 'resolve':
        from stock_fetch import name_to_bs_code
        code = name_to_bs_code(name)
        if not code:
            raise ValueError(f'找不到 A 股简称：{name}')
        return {'state': 'resolved', 'code': code}
    if kind == 'catalog':
        result = index_catalog(ak.stock_zh_index_spot_sina().to_dict('records'))
        atomic_json(CACHE / 'index_catalog.json', result)
        return {'state': 'updated', 'catalog': result}
    if kind == 'index':
        if job.get('fallback'):
            frame = ak.stock_zh_index_daily_tx(symbol=job['code'], start_date=START_DATE.replace('-', ''), end_date=datetime.now(TZ).strftime('%Y%m%d'))
            frame = frame.rename(columns={'amount': 'volume'})
            source = 'Tencent'
        else:
            frame = ak.stock_zh_index_daily(symbol=job['code'])
            source = 'Sina'
        frame = frame.rename(columns={'date': '日期', 'close': f'{name}收盘价', 'open': '开盘价', 'high': '最高价', 'low': '最低价', 'volume': '成交量', 'amount': '成交额'})
        destination = ROOT / 'all_indices_data' / job['filename']
    elif kind == 'stock':
        from stock_fetch import fetch_stock_kline, _merge_to_csv_df
        adjusted, raw, source = fetch_stock_kline(job['code'], START_DATE, datetime.now(TZ).strftime('%Y-%m-%d'))
        if adjusted.empty or raw.empty:
            raise ValueError('Stock source did not return both adjusted and raw prices')
        frame = _merge_to_csv_df(adjusted, raw, name)
        destination = ROOT / 'financial_data' / (name + '.csv')
    elif kind == 'dividend':
        from dividend_fetch import fetch_distributions
        destination = ROOT / 'dividend_data' / (name + '_分红.csv')
        previous = pd.read_csv(destination) if destination.exists() else None
        frame = fetch_distributions(job['code'], previous)
        publish_csv(frame, destination, backup)
        return {'state': 'updated', 'rows': len(frame), 'source': 'CNINFO',
                'latest_date': frame['日期'].max() if len(frame) else None}
    elif kind == 'realtime':
        response = requests.get('https://hq.sinajs.cn/list=' + ','.join(code.replace('.', '') for code in job['codes']), headers={'Referer': 'https://finance.sina.com.cn/'}, timeout=(5, 12))
        response.raise_for_status()
        response.encoding = 'gbk'
        records = []
        for line in response.text.splitlines():
            if '="' not in line:
                continue
            symbol, payload = line.split('="', 1)
            items = payload.rstrip('";').split(',')
            if len(items) < 32 or not items[0]:
                continue
            previous, current = float(items[2]), float(items[3])
            records.append({'代码': symbol.split('_')[-1], '资产名称': items[0], '最新价': current, '涨跌幅(%)': round((current / previous - 1) * 100, 2) if previous else 0, '行情日期': items[30], '行情时间': items[31]})
        if len(records) != len(job['codes']):
            raise ValueError('Realtime source returned an incomplete stock snapshot')
        publish_csv(pd.DataFrame(records), ROOT / 'realtime_data/realtime_snapshot.csv', backup)
        return {'state': 'updated', 'rows': len(records), 'latest_date': max(row['行情日期'] for row in records)}
    else:
        raise ValueError('Unknown worker type')
    existing = pd.read_csv(destination) if destination.exists() else None
    combined = merge_prices(existing, frame, name, stock=kind == 'stock')
    publish_csv(combined, destination, backup)
    return {'state': 'updated', 'rows': len(combined), 'latest_date': str(combined['日期'].max()), 'source': source, 'file': str(destination.relative_to(ROOT))}


def run_isolated(job: dict, run_dir: Path, *, timeout: float = 45) -> dict:
    identifier = job['kind'] + '-' + safe_name(job.get('code', 'all'))
    job_path = run_dir / (identifier + '.json')
    result_path = run_dir / (identifier + '.result.json')
    job_path.write_text(json.dumps({**job, 'result_path': str(result_path)}, ensure_ascii=False), encoding='utf-8')
    try:
        completed = subprocess.run([sys.executable, '-u', str(Path(__file__).resolve()), '--worker', str(job_path)], cwd=ROOT, capture_output=True, text=True, timeout=timeout)
        (run_dir / (identifier + '.log')).write_text(completed.stdout + '\n' + completed.stderr, encoding='utf-8')
        if completed.returncode:
            error = completed.stderr.strip().splitlines()[-1] if completed.stderr.strip() else f'exit {completed.returncode}'
            return {'state': 'failed', 'error': error[:300]}
        return json.loads(result_path.read_text())
    except subprocess.TimeoutExpired:
        return {'state': 'failed', 'error': f'Source exceeded {timeout:g}s timeout'}
    except (OSError, ValueError) as error:
        return {'state': 'failed', 'error': str(error)[:300]}


def last_date(path: Path) -> str:
    import pandas as pd
    try:
        latest = pd.to_datetime(pd.read_csv(path, usecols=['日期'])['日期'], errors='coerce').max()
        return '' if pd.isna(latest) else latest.strftime('%Y-%m-%d')
    except (OSError, ValueError, KeyError):
        return ''


def account_pairs():
    import db_manager as db
    with db.get_conn() as conn:
        return conn.execute("SELECT u.username, a.account_name FROM accounts a JOIN users u ON a.user_id=u.id").fetchall()


def held_stocks(accounts):
    import db_manager as db
    import portfolio_engine as pe
    ctx = pe.get_market_context(pe.compute_market_fingerprint())
    as_of = datetime.now(TZ).date()
    calendar = ctx.portfolio_df.loc[ctx.portfolio_df['日期'].dt.date <= as_of]
    held = set()
    for user, account in accounts:
        trades = db.get_trades(user, account)
        if trades.empty:
            continue
        buys = set(trades.loc[trades['操作类型'] == '买入股票', '标的'].dropna())
        if not buys:
            continue
        # Replay settlement with the same cash checks and share distributions as reports.
        # A missing quote must not prevent discovery of the position needing that quote.
        missing = buys.difference(ctx.stock_names)
        prices = calendar.assign(**{name + '收盘价': 0.0 for name in missing})
        names = [*ctx.stock_names, *missing]
        start = pe.get_acc_start_date(user, account, ctx.global_min_date)
        frame = pe.run_simulation(prices, names, ctx.dividend_book, start, trades)
        if not frame.empty:
            held.update(name for name in names if frame.iloc[-1][name + '_持仓'] > 0)
    return held


def stock_code(name, config, execute):
    if not name or name != safe_name(name):
        raise ValueError('股票简称无效')
    for code, registered in config.items():
        if registered == name:
            return code
    result = execute({'kind': 'resolve', 'name': name})
    if result['state'] != 'resolved':
        raise ValueError(result.get('error', '股票代码查询失败'))
    code = result['code']
    if code in config and config[code] != name:
        raise ValueError('同一代码已登记其他简称，请核对')
    config[code] = name
    atomic_json(ROOT / 'stock_config.json', config)
    return code


def initialize_stock(name, *, force=False):
    if not name or name != safe_name(name):
        raise ValueError('股票简称无效')
    CACHE.mkdir(parents=True, exist_ok=True)
    with (CACHE / 'refresh.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        config = json.loads((ROOT / 'stock_config.json').read_text())
        current = last_date(ROOT / 'financial_data' / (name + '.csv'))
        target = last_date(ROOT / 'all_indices_data' / BENCHMARK['filename'])
        if not force and name in config.values() and current and target and current >= target:
            return '已有行情覆盖最新交易日'
        run_id = 'init_' + datetime.now(TZ).strftime('%Y%m%d_%H%M%S_%f')
        directory = CACHE / 'runs' / run_id
        directory.mkdir(parents=True)
        def execute(job):
            return run_isolated({**job, 'backup': str(ROOT / 'backups' / run_id)}, directory)
        code = stock_code(name, config, execute)
        for kind in ('stock', 'dividend'):
            result = execute({'kind': kind, 'code': code, 'name': name})
            if result['state'] == 'failed':
                if kind == 'dividend':
                    return '股价已更新，分红将在持仓期间定时重试'
                raise ValueError(result['error'])
        return '历史行情及分红已更新'


def initialize_added_buys(previous, updated):
    def buys(frame):
        return Counter((str(row['日期'])[:10], row['标的'], row['数量(股)'])
                       for row in frame.to_dict('records')
                       if row.get('操作类型') == '买入股票' and isinstance(row.get('标的'), str)
                       and row.get('数量(股)') and row['数量(股)'] > 0)
    for name in sorted({key[1] for key in buys(updated) - buys(previous)}):
        initialize_stock(name)


def fetch_data_now(*, force: bool = False, workers: int = 4, timeout: float = 45) -> dict:
    CACHE.mkdir(parents=True, exist_ok=True)
    with (CACHE / 'refresh.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            log('已有行情刷新任务运行，本次跳过')
            return {'state': 'already_running'}
        run_id = datetime.now(TZ).strftime('%Y%m%d_%H%M%S_%f')
        run_dir = CACHE / 'runs' / run_id
        run_dir.mkdir(parents=True)
        backup = ROOT / 'backups' / ('auto_fetch_' + run_id)
        status = {'state': 'running', 'started_at': now(), 'force': force, 'run_id': run_id, 'results': [], 'backup': str(backup)}
        status_path = CACHE / 'fetch_status.json'
        atomic_json(status_path, status)
        log(f'开始行情刷新，单个来源限时 {timeout:g} 秒，并发 {workers}')
        stocks = json.loads((ROOT / 'stock_config.json').read_text(encoding='utf-8'))
        deadline = time.monotonic() + 1800
        def execute(job):
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                return {'state': 'failed', 'error': 'Refresh reached its 30-minute deadline'}
            return run_isolated({**job, 'backup': str(backup), 'staging': str(run_dir / 'dividends')}, run_dir, timeout=min(timeout, remaining))
        def record(job, result):
            status['results'].append({key: value for key, value in {**job, **result}.items() if key not in ('backup', 'staging', 'catalog')})
            status['progress_at'] = now()
            atomic_json(status_path, status)
        benchmark = {'kind': 'index', **BENCHMARK}
        accounts = account_pairs()
        benchmark_result = execute(benchmark) if accounts else {'state': 'unused'}
        if benchmark_result['state'] == 'failed':
            benchmark_result = execute({**benchmark, 'fallback': True})
        if accounts:
            record(benchmark, benchmark_result)
        target_date = benchmark_result.get('latest_date') or last_date(ROOT / 'all_indices_data/上证指数.csv')
        status['latest_trade_date'] = target_date
        config = stocks
        stocks = {}
        for name in sorted(held_stocks(accounts) if accounts else []):
            try:
                stocks[stock_code(name, config, execute)] = name
            except ValueError as error:
                record({'kind': 'resolve', 'name': name}, {'state': 'failed', 'error': str(error)})
        status['active_stocks'] = list(stocks.values())
        jobs = [{'kind': 'stock', 'code': code, 'name': name} for code, name in stocks.items()]
        jobs += [{'kind': 'dividend', 'code': code, 'name': name} for code, name in stocks.items()]
        if stocks:
            jobs.append({'kind': 'realtime', 'codes': list(stocks)})
        def process_jobs(items, *, allow_skip=False):
            pending = []
            for job in items:
                directory = 'financial_data' if job['kind'] == 'stock' else 'all_indices_data'
                filename = job.get('filename', job.get('name', '') + '.csv')
                if allow_skip and not force and target_date and last_date(ROOT / directory / filename) >= target_date:
                    record(job, {'state': 'current', 'latest_date': target_date})
                else:
                    pending.append(job)
            failures = []
            with ThreadPoolExecutor(max_workers=workers) as executor:
                futures = {executor.submit(execute, job): job for job in pending}
                for index, future in enumerate(as_completed(futures), 1):
                    job, result = futures[future], future.result()
                    if result['state'] == 'failed':
                        failures.append(job)
                    else:
                        record(job, result)
                    if index % 25 == 0 or index == len(pending):
                        log(f'{items[0]["kind"] if items else "task"} 进度 {index}/{len(pending)}，待重试 {len(failures)}')
            for job in failures:
                retry = {**job, 'fallback': True} if job['kind'] == 'index' else job
                result = execute(retry)
                record(job, result)
                if result['state'] == 'failed':
                    log(f'{job["kind"]} {job.get("code", "")} 失败: {result["error"]}')
        # Core assets are independent of the much larger market-index catalogue.
        process_jobs(jobs[:len(stocks)], allow_skip=True)
        process_jobs(jobs[len(stocks):])
        status['index_count'] = int(bool(accounts))
        failures = [result for result in status['results'] if result['state'] == 'failed']
        status['state'] = 'partial' if failures else 'completed'
        status['finished_at'] = now()
        status['counts'] = dict(Counter(result['state'] for result in status['results']))
        atomic_json(status_path, status)
        atomic_json(run_dir / 'summary.json', status)
        log(f'行情刷新结束: {status["state"]}，统计 {status["counts"]}，最新交易日 {target_date}')
        return status


def run_scheduler() -> None:
    from apscheduler.events import EVENT_JOB_ERROR, EVENT_JOB_EXECUTED
    from apscheduler.schedulers.blocking import BlockingScheduler
    from apscheduler.triggers.cron import CronTrigger
    CACHE.mkdir(parents=True, exist_ok=True)
    with (CACHE / 'scheduler.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise SystemExit('An IAMS fetch scheduler is already running')
        scheduler = BlockingScheduler(timezone=TZ)
        trigger = CronTrigger(day_of_week='mon-fri', hour=18, minute=0, timezone=TZ)
        scheduler.add_job(fetch_data_now, trigger, id='market_refresh', max_instances=1, coalesce=True, misfire_grace_time=3600)
        started_at = now()
        def save_schedule_status(_event=None):
            job = scheduler.get_job('market_refresh')
            next_run = getattr(job, 'next_run_time', None) or trigger.get_next_fire_time(None, datetime.now(TZ))
            atomic_json(CACHE / 'scheduler_status.json', {'pid': os.getpid(), 'started_at': started_at, 'timezone': str(TZ), 'schedule': 'Monday-Friday 18:00', 'next_run_at': next_run.isoformat()})
        scheduler.add_listener(save_schedule_status, EVENT_JOB_EXECUTED | EVENT_JOB_ERROR)
        save_schedule_status()
        next_run = trigger.get_next_fire_time(None, datetime.now(TZ))
        log(f'自动抓取已启动，周一至周五 18:00（北京时间）；下次运行 {next_run.isoformat()}')
        def stop(*_):
            scheduler.shutdown(wait=False)
        signal.signal(signal.SIGTERM, stop)
        signal.signal(signal.SIGINT, stop)
        scheduler.start()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--once', action='store_true', help='Refresh now and exit')
    parser.add_argument('--force', action='store_true', help='Reload full history since 2023, including current files')
    parser.add_argument('--workers', type=int, default=4)
    parser.add_argument('--timeout', type=float, default=45)
    parser.add_argument('--worker', type=Path, help=argparse.SUPPRESS)
    options = parser.parse_args()
    if options.worker:
        job = json.loads(options.worker.read_text())
        result = worker(job)
        atomic_json(Path(job['result_path']), result)
        return 0
    if options.once:
        if options.workers < 1 or options.timeout <= 0:
            parser.error('workers and timeout must be positive')
        return 0 if fetch_data_now(force=options.force, workers=options.workers, timeout=options.timeout)['state'] == 'completed' else 1
    run_scheduler()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
