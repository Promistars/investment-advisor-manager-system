# 文件：db_manager.py (数据库驱动模块)
import sqlite3
import pandas as pd
from datetime import datetime

DB_FILE = "trading_system.db"
TRADE_COLUMNS = [
    '日期', '操作类型', '标的', '数量(股)', '成交单价(¥)', '实际结算总金额(¥)',
    '手续费(¥)', '印花税(¥)', '过户费(¥)',
]

def get_conn():
    return sqlite3.connect(DB_FILE)

def init_db():
    """初始化数据库表结构"""
    with get_conn() as conn:
        cursor = conn.cursor()
        # 1. 用户表
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                password TEXT NOT NULL
            )
        ''')
        # 2. 投资账户表
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS accounts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                account_name TEXT NOT NULL,
                last_accessed DATETIME,
                account_kind TEXT NOT NULL DEFAULT 'managed',
                parent_account_id INTEGER,
                FOREIGN KEY (user_id) REFERENCES users (id),
                FOREIGN KEY (parent_account_id) REFERENCES accounts (id),
                UNIQUE(user_id, account_name)
            )
        ''')
        account_columns = {row[1] for row in cursor.execute("PRAGMA table_info(accounts)").fetchall()}
        if "account_kind" not in account_columns:
            cursor.execute("ALTER TABLE accounts ADD COLUMN account_kind TEXT NOT NULL DEFAULT 'managed'")
        if "parent_account_id" not in account_columns:
            cursor.execute("ALTER TABLE accounts ADD COLUMN parent_account_id INTEGER")
        cursor.execute("CREATE INDEX IF NOT EXISTS idx_accounts_parent ON accounts(parent_account_id)")
        # 3. 交易流水表
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS trades (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                account_id INTEGER NOT NULL,
                日期 DATETIME,
                操作类型 TEXT,
                标的 TEXT,
                "数量(股)" REAL,
                "成交单价(¥)" REAL,
                "实际结算总金额(¥)" REAL,
                "手续费(¥)" REAL NOT NULL DEFAULT 0,
                "印花税(¥)" REAL NOT NULL DEFAULT 0,
                "过户费(¥)" REAL NOT NULL DEFAULT 0,
                FOREIGN KEY (account_id) REFERENCES accounts (id)
            )
        ''')
        trade_columns = {row[1] for row in cursor.execute("PRAGMA table_info(trades)").fetchall()}
        for column in ('手续费(¥)', '印花税(¥)', '过户费(¥)'):
            if column not in trade_columns:
                cursor.execute(f'ALTER TABLE trades ADD COLUMN "{column}" REAL NOT NULL DEFAULT 0')
        conn.commit()

# --- 用户管理接口 ---
def get_user_id(username):
    with get_conn() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT id FROM users WHERE username=?", (username,))
        res = cursor.fetchone()
        return res[0] if res else None

def get_user_accounts(username):
    user_id = get_user_id(username)
    if not user_id: return []
    with get_conn() as conn:
        cursor = conn.cursor()
        cursor.execute(
            """
            SELECT a.account_name, a.last_accessed, a.account_kind, p.account_name
            FROM accounts a
            LEFT JOIN accounts p ON p.id = a.parent_account_id
            WHERE a.user_id=?
            ORDER BY a.last_accessed DESC, a.id DESC
            """,
            (user_id,),
        )
        return [
            {
                "name": row[0],
                "last_accessed": row[1],
                "account_kind": row[2] or "managed",
                "parent_account_name": row[3],
            }
            for row in cursor.fetchall()
        ]

def create_account(username, account_name, *, account_kind="managed", parent_account_id=None):
    user_id = get_user_id(username)
    if not user_id:
        return False
    with get_conn() as conn:
        cursor = conn.cursor()
        try:
            now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            cursor.execute(
                "INSERT INTO accounts (user_id, account_name, last_accessed, account_kind, parent_account_id) VALUES (?, ?, ?, ?, ?)",
                (user_id, account_name, now_str, account_kind, parent_account_id),
            )
            conn.commit()
            return True
        except sqlite3.IntegrityError:
            return False

def get_account_meta(username, account_name):
    user_id = get_user_id(username)
    if not user_id:
        return None
    with get_conn() as conn:
        row = conn.execute(
            """
            SELECT a.id, a.account_kind, a.parent_account_id, p.account_name
            FROM accounts a
            LEFT JOIN accounts p ON p.id = a.parent_account_id
            WHERE a.user_id=? AND a.account_name=?
            """,
            (user_id, account_name),
        ).fetchone()
    if not row:
        return None
    return {
        "id": row[0],
        "account_kind": row[1] or "managed",
        "is_house_account": (row[1] or "managed") == "house",
        "parent_account_id": row[2],
        "parent_account_name": row[3],
    }

def is_house_account(username, account_name):
    meta = get_account_meta(username, account_name)
    return bool(meta and meta["is_house_account"])

def update_account_access(username, account_name):
    user_id = get_user_id(username)
    with get_conn() as conn:
        cursor = conn.cursor()
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        cursor.execute("UPDATE accounts SET last_accessed=? WHERE user_id=? AND account_name=?", (now_str, user_id, account_name))
        conn.commit()

# --- 交易流水读写接口 ---
def get_account_id(username, account_name):
    user_id = get_user_id(username)
    with get_conn() as conn:
        cursor = conn.cursor()
        cursor.execute("SELECT id FROM accounts WHERE user_id=? AND account_name=?", (user_id, account_name))
        res = cursor.fetchone()
        return res[0] if res else None

def get_trades(username, account_name):
    acc_id = get_account_id(username, account_name)
    if not acc_id:
        return pd.DataFrame(columns=TRADE_COLUMNS)
    with get_conn() as conn:
        quoted = ", ".join(f'"{col}"' for col in TRADE_COLUMNS)
        df = pd.read_sql_query(f"SELECT {quoted} FROM trades WHERE account_id=? ORDER BY 日期, id", conn, params=(acc_id,))
        if not df.empty:
            df['日期'] = pd.to_datetime(df['日期'])
        return df

def get_all_trades_for_user(username):
    """Single query: all account trade logs for hall batch P/L."""
    user_id = get_user_id(username)
    cols = TRADE_COLUMNS
    empty = pd.DataFrame(columns=cols)
    if not user_id:
        return {}
    with get_conn() as conn:
        df = pd.read_sql_query(
            """
            SELECT a.account_name, t.日期, t.操作类型, t.标的,
                   t."数量(股)", t."成交单价(¥)", t."实际结算总金额(¥)",
                   t."手续费(¥)", t."印花税(¥)", t."过户费(¥)"
            FROM trades t
            JOIN accounts a ON t.account_id = a.id
            WHERE a.user_id = ?
            ORDER BY a.account_name, t.日期, t.id
            """,
            conn,
            params=(user_id,),
        )
    if df.empty:
        return {}
    df['日期'] = pd.to_datetime(df['日期'], format='mixed', errors='coerce')
    result = {}
    for name, group in df.groupby('account_name', sort=False):
        result[name] = group[cols].reset_index(drop=True)
    return result

def save_trades(username, account_name, df):
    """覆盖保存指定账户的流水表。"""
    acc_id = get_account_id(username, account_name)
    if not acc_id: return
    try:
        import portfolio_engine as pe
        pe.invalidate_user_snapshots(username)
    except Exception:
        pass
    
    # 准备写入数据库的数据，追加 account_id
    df_to_save = df.copy()
    for col in TRADE_COLUMNS:
        if col not in df_to_save.columns:
            df_to_save[col] = 0.0 if col in {'手续费(¥)', '印花税(¥)', '过户费(¥)'} else None
    df_to_save = df_to_save[TRADE_COLUMNS]
    df_to_save['account_id'] = acc_id
    
    with get_conn() as conn:
        cursor = conn.cursor()
        # 清空该账户旧数据，使用全量覆盖的方式确保和前端 editor 完全同步
        cursor.execute("DELETE FROM trades WHERE account_id=?", (acc_id,))
        if not df_to_save.empty:
            # --- 💡 SQLite 终极格式转化防御 (隔离前端对象) ---
            sql_df = df_to_save.copy()
            
            # 智能嗅探所有疑似日期的列，强行洗成纯文本字符串！
            for col in sql_df.columns:
                if 'date' in str(col).lower() or '日期' in str(col):
                    sql_df[col] = pd.to_datetime(sql_df[col]).dt.strftime('%Y-%m-%d')
                    
            # 用洗干净的字符串副本去存数据库，绝不报错
            sql_df.to_sql('trades', conn, if_exists='append', index=False)

def delete_account(username, account_name):
    """安全删除账户及其所有关联的交易流水"""
    meta = get_account_meta(username, account_name)
    if not meta:
        return False

    with get_conn() as conn:
        cursor = conn.cursor()
        account_ids = [meta["id"]]
        if meta["account_kind"] == "managed":
            account_ids.extend(
                row[0] for row in cursor.execute(
                    "SELECT id FROM accounts WHERE parent_account_id=?",
                    (meta["id"],),
                ).fetchall()
            )
        placeholders = ",".join("?" for _ in account_ids)
        cursor.execute(f"DELETE FROM trades WHERE account_id IN ({placeholders})", account_ids)
        cursor.execute(f"DELETE FROM accounts WHERE id IN ({placeholders})", account_ids)
        conn.commit()
    try:
        import portfolio_engine as pe
        pe.invalidate_user_snapshots(username)
    except Exception:
        pass
    return True

# ==========================================
# 投顾总结与寄语存储引擎 (支持按期归档与删除)
# ==========================================
import json
import os

COMMENTARY_FILE = "commentaries.json"

def get_all_commentaries(username, acc_name):
    """获取该账户下所有已存的寄语字典"""
    if not os.path.exists(COMMENTARY_FILE): return {}
    with open(COMMENTARY_FILE, 'r', encoding='utf-8') as f:
        data = json.load(f)
    prefix = f"{username}_{acc_name}_"
    # 返回剔除前缀后的真实报告名称作为 key
    return {k[len(prefix):]: v for k, v in data.items() if k.startswith(prefix)}

def get_commentary(username, acc_name, report_name):
    """获取特定一期的投顾寄语"""
    if not os.path.exists(COMMENTARY_FILE): return ""
    with open(COMMENTARY_FILE, 'r', encoding='utf-8') as f:
        data = json.load(f)
    return data.get(f"{username}_{acc_name}_{report_name}", "")
    
def save_commentary(username, acc_name, report_name, text):
    """保存或更新特定一期的寄语"""
    data = {}
    if os.path.exists(COMMENTARY_FILE):
        with open(COMMENTARY_FILE, 'r', encoding='utf-8') as f:
            data = json.load(f)
    data[f"{username}_{acc_name}_{report_name}"] = text
    with open(COMMENTARY_FILE, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=4)

def delete_commentary(username, acc_name, report_name):
    """彻底删除特定一期的寄语"""
    if not os.path.exists(COMMENTARY_FILE): return
    with open(COMMENTARY_FILE, 'r', encoding='utf-8') as f:
        data = json.load(f)
    key = f"{username}_{acc_name}_{report_name}"
    if key in data:
        del data[key]
        with open(COMMENTARY_FILE, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=4)
