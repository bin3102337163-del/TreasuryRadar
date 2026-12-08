"""美国财政部发债与回购监控 · 后台服务
FastAPI：本地缓存秒开 + 后台静默刷新 + 网络容错重试。
数据源：美国财政部 Fiscal Data 公开接口（无需 API Key）。
"""
from __future__ import annotations

import json
import os
import statistics
import sys
import threading
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from fastapi import FastAPI
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

_APP_DIR = Path(__file__).resolve().parent
if str(_APP_DIR) not in sys.path:
    sys.path.insert(0, str(_APP_DIR))

from paths import get_data_dir, get_resource_dir  # noqa: E402

DATA_DIR = get_data_dir()
STATIC_DIR = get_resource_dir() / "app" / "static"
CACHE_FILE = DATA_DIR / "cache.json"

API = "https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/"
EP_AUCTIONS = API + "od/auctions_query"
EP_BUYBACKS = API + "od/buybacks_operations"
EP_TGA = API + "dts/operating_cash_balance"

REFRESH_INTERVAL = 30 * 60  # 后台定时刷新：30 分钟
YI = 1e8  # 1 亿美元
try:
    _US_ET = ZoneInfo("America/New_York")
    _BJT = ZoneInfo("Asia/Shanghai")
except ZoneInfoNotFoundError:
    _US_ET = timezone(timedelta(hours=-5))
    _BJT = timezone(timedelta(hours=8))


def us_today() -> date:
    """美国东部时间当前日期（与财政部拍卖/TGA/回购官方日历对齐）。"""
    return datetime.now(_US_ET).date()


def et_to_bjt(d_str: str | None, t_str: str | None) -> dict:
    """将美东日期 + 12小时制时间转为北京时间（自动处理冬令时/夏令时）。"""
    if not d_str or not t_str:
        return {}
    try:
        dt_et = datetime.strptime(f"{d_str} {t_str}", "%Y-%m-%d %I:%M %p").replace(tzinfo=_US_ET)
        dt_bj = dt_et.astimezone(_BJT)
        return {"date": dt_bj.strftime("%Y-%m-%d"), "time": dt_bj.strftime("%H:%M")}
    except ValueError:
        return {}


# ───────────────────────── 工具 ─────────────────────────
def num(v):
    """接口里缺失值是字符串 'null'，统一转 None / float。"""
    if v is None:
        return None
    if isinstance(v, str):
        s = v.strip()
        if s == "" or s.lower() == "null":
            return None
        try:
            return float(s)
        except ValueError:
            return None
    return float(v)


def txt(v):
    if v is None:
        return None
    s = str(v).strip()
    return None if s == "" or s.lower() == "null" else s


def percentile_value(values, q):
    """线性插值分位数，q∈[0,100]。"""
    if not values:
        return None
    vs = sorted(values)
    if len(vs) == 1:
        return vs[0]
    k = (len(vs) - 1) * q / 100.0
    f = int(k)
    c = min(f + 1, len(vs) - 1)
    return vs[f] + (vs[c] - vs[f]) * (k - f)


def percent_rank(values, x):
    """x 在 values 中的百分位（≤x 的占比）。"""
    if not values:
        return None
    return round(100.0 * sum(1 for v in values if v <= x) / len(values))


# ───────────────────────── 网络层（分页 + 重试） ─────────────────────────
def _client(trust_env: bool):
    return httpx.Client(timeout=httpx.Timeout(45.0, connect=15.0), trust_env=trust_env,
                        headers={"User-Agent": "TreasuryMonitor/1.0"}, follow_redirects=True)


def fetch_all(url: str, params: dict, page_size: int = 10000):
    """分页拉取全部数据；超时/代理波动自动重试（并在直连/走系统代理之间切换）。"""
    rows, page = [], 1
    last_err = None
    while True:
        p = dict(params)
        p["page[size]"] = page_size
        p["page[number]"] = page
        payload = None
        for attempt in range(6):
            trust = attempt % 2 == 0  # 偶数次走系统代理环境变量，奇数次直连
            try:
                with _client(trust) as c:
                    r = c.get(url, params=p)
                    r.raise_for_status()
                    payload = r.json()
                break
            except Exception as e:  # noqa: BLE001
                last_err = e
                time.sleep(min(1.5 * (attempt + 1), 8))
        if payload is None:
            raise RuntimeError(f"请求失败：{last_err}")
        rows.extend(payload.get("data", []))
        total_pages = int(payload.get("meta", {}).get("total-pages", 1) or 1)
        if page >= total_pages:
            break
        page += 1
    return rows


# ───────────────────────── 拍卖数据 ─────────────────────────
def categorize(r: dict) -> str:
    """官方原版品种：Bills / CMB / Notes / Bonds / TIPS-FRN（不做长债/短债合并）。"""
    if (txt(r.get("cash_management_bill_cmb")) or "").lower() == "yes":
        return "CMB"
    if (txt(r.get("floating_rate")) or "").lower() == "yes" or (txt(r.get("inflation_index_security")) or "").lower() == "yes":
        return "TIPS/FRN"
    st = (txt(r.get("security_type")) or "").lower()
    if st == "bill":
        return "Bills"
    if st == "note":
        return "Notes"
    if st == "bond":
        return "Bonds"
    if st in ("tips", "frn"):
        return "TIPS/FRN"
    return "Notes"


TD = "https://www.treasurydirect.gov/TA_WS/securities/"


def _td_get(path: str, params: dict):
    last = None
    for attempt in range(6):
        try:
            with _client(attempt % 2 == 0) as c:
                r = c.get(TD + path, params={**params, "format": "json"})
                r.raise_for_status()
                return r.json()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(min(1.5 * (attempt + 1), 8))
    raise RuntimeError(f"TreasuryDirect 请求失败：{last}")


def _d10(v):
    s = txt(v)
    return s[:10] if s else None


def map_td(r: dict) -> dict | None:
    """TreasuryDirect 记录 → 与 Fiscal Data 相同的内部结构。"""
    t = (txt(r.get("type")) or txt(r.get("securityType")) or "")
    cmb = (txt(r.get("cashManagementBill")) or "").lower() == "yes" or t == "CMB"
    if cmb:
        cat = "CMB"
    elif t in ("TIPS", "FRN") or (txt(r.get("floatingRate")) or "").lower() == "yes" or (txt(r.get("inflationProtected")) or "").lower() == "yes":
        cat = "TIPS/FRN"
    else:
        cat = {"bill": "Bills", "note": "Notes", "bond": "Bonds"}.get((txt(r.get("securityType")) or t).lower(), "Notes")
    auction = _d10(r.get("auctionDate")) or _d10(r.get("competitiveAuctionCloseDate"))
    issue = _d10(r.get("issueDate"))
    if not auction or not issue:
        return None
    return {
        "cusip": txt(r.get("cusip")), "type": txt(r.get("securityType")) if not cmb else "Bill",
        "term": txt(r.get("securityTerm")), "cat": cat, "cmb": cmb,
        "announce": _d10(r.get("announcementDate")), "auction": auction, "issue": issue,
        "maturity": _d10(r.get("maturityDate")),
        "offering": num(r.get("offeringAmount")),
        "accepted": num(r.get("totalAccepted")) or num(r.get("grandTotalParAwarded")),
        "btc": num(r.get("bidToCoverRatio")),
        "reopening": (txt(r.get("reopening")) or "").lower() == "yes",
        "record": None, "src": "TD",
    }


def build_auctions():
    since = (us_today() - timedelta(days=366)).isoformat()
    out, errs = {}, []
    fd_latest = None
    # ① Fiscal Data（历史，全分页；已验证其 auctions_query 目前只更新到 2026-10-30）
    try:
        raw = fetch_all(EP_AUCTIONS, {"filter": f"auction_date:gte:{since}", "sort": "auction_date"})
        for r in raw:
            x = {
                "cusip": txt(r.get("cusip")), "type": txt(r.get("security_type")), "term": txt(r.get("security_term")),
                "cat": categorize(r), "cmb": (txt(r.get("cash_management_bill_cmb")) or "").lower() == "yes",
                "announce": txt(r.get("announcemt_date")), "auction": txt(r.get("auction_date")), "issue": txt(r.get("issue_date")),
                "maturity": txt(r.get("maturity_date")), "offering": num(r.get("offering_amt")),
                "accepted": num(r.get("total_accepted")), "btc": num(r.get("bid_to_cover_ratio")),
                "reopening": (txt(r.get("reopening")) or "").lower() == "yes", "record": txt(r.get("record_date")), "src": "FD",
            }
            if x["auction"] and x["issue"]:
                out[(x["cusip"], x["issue"])] = x
        fd_latest = max((x["issue"] for x in out.values()), default=None)
    except Exception as e:  # noqa: BLE001
        errs.append(f"FiscalData:{e}")
    # ② TreasuryDirect（补齐近期已拍卖 + 未来已公告；同一 CUSIP+结算日以 TD 为准）
    try:
        start = (datetime.strptime(fd_latest, "%Y-%m-%d").date() - timedelta(days=45)).isoformat() if fd_latest else since
        end = (us_today() + timedelta(days=400)).isoformat()
        td = _td_get("search", {"startDate": start, "endDate": end})
        td += _td_get("upcoming", {})
        for r in td:
            x = map_td(r)
            if x:
                out[(x["cusip"], x["issue"])] = x
    except Exception as e:  # noqa: BLE001
        errs.append(f"TreasuryDirect:{e}")
    if not out:
        raise RuntimeError("; ".join(errs) or "无发债数据")
    rows = sorted(out.values(), key=lambda x: (x["issue"], x["auction"], x["term"] or ""))
    return rows

# ───────────────────────── 回购数据 + 分池判定 ─────────────────────────
LONG_BUCKETS = {"10Y to 20Y", "20Y to 30Y"}  # 10Y–30Y 普通长债（Nominal Coupons）


def buyback_group(r: dict) -> str:
    return f"{r['purpose']}|{r['sec']}|{r['bucket']}"


def classify_buybacks(rows: list[dict], only_ids: set | None = None) -> list[dict]:
    """rows: 已规范化的回购记录（purpose/sec/bucket/limit/accepted/offered/op_date）。
    就地写入 fill / dealer / pct / p80 / level / reasons。"""
    by_group: dict[str, list[dict]] = {}
    for r in rows:
        by_group.setdefault(buyback_group(r), []).append(r)

    for g, items in by_group.items():
        done_vals = [i["accepted"] for i in items if i["accepted"] is not None]
        p80 = percentile_value(done_vals, 80)
        for r in items:
            r["group"] = g
            r["group_n"] = len(done_vals)
            r["p80"] = p80
            lim, acc, off = r["limit"], r["accepted"], r["offered"]
            r["fill"] = (acc / lim) if (acc is not None and lim) else None
            r["dealer"] = (off / lim) if (off is not None and lim) else None
            r["pct"] = percent_rank(done_vals, acc) if acc is not None and done_vals else None
            # 过去一个季度（90 天）同组常规上限
            od = datetime.strptime(r["op_date"], "%Y-%m-%d").date()
            prev = [i["limit"] for i in items if i is not r and i["limit"]
                    and od - timedelta(days=90) <= datetime.strptime(i["op_date"], "%Y-%m-%d").date() < od]
            r["prev_cap"] = max(prev) if prev else None

            reasons, level = [], "silent"
            is_tips = r["sec"] == "TIPS"
            # 重磅 ①：最高限额突破过去 1 个季度常规上限（TIPS 须翻倍才算提额）
            if r["prev_cap"] and lim:
                if (not is_tips and lim > r["prev_cap"]) or (is_tips and lim >= 2 * r["prev_cap"]):
                    reasons.append(f"policy_raise:最高限额 {lim / YI:,.1f} 亿美元，高于过去一个季度同组常规上限 {r['prev_cap'] / YI:,.1f} 亿美元")
                    level = "heavy"
            # 重磅 ②：10Y–30Y 普通长债吃满率 ≥ 90% 且成交 ≥ 同组 P80
            if (r["sec"] == "Nominal Coupons" and r["bucket"] in LONG_BUCKETS and r["fill"] is not None
                    and r["fill"] >= 0.9 and p80 is not None and acc >= p80):
                reasons.append(f"long_full:吃满率 {r['fill'] * 100:.0f}% 且成交 ≥ 同组 P80（{p80 / YI:,.1f} 亿美元）")
                level = "heavy"
            # 大额落地：1M–2Y 现金管理回购单次成交 ≥ 100 亿美元
            if (level != "heavy" and r["purpose"] == "Cash Management" and r["bucket"] == "1Mo to 2Y"
                    and acc is not None and acc >= 100 * YI):
                reasons.append(f"cash_big:现金管理回购成交 {acc / YI:,.1f} 亿美元 ≥ 100 亿美元")
                level = "big"
            # 静默：TIPS 常规 / 吃满率 < 30%（上面未升级的一律静默）
            if level == "silent":
                if is_tips:
                    reasons.append("silent:TIPS 常规回购，静默入库")
                elif r["fill"] is not None and r["fill"] < 0.3:
                    reasons.append("silent:吃满率低于 30%，静默入库")
                else:
                    reasons.append("silent:未触发提醒条件，静默入库")
            r["level"] = level
            r["reasons"] = reasons
    return rows


def normalize_buyback(r: dict) -> dict:
    op_d = txt(r.get("operation_date"))
    st = txt(r.get("operation_start_time_est"))
    cl = txt(r.get("operation_close_time_est"))
    bj_st = et_to_bjt(op_d, st)
    bj_cl = et_to_bjt(op_d, cl)
    return {
        "id": f"{r.get('operation_date')}|{r.get('operation_type')}|{r.get('security_type')}|{r.get('maturity_bucket')}",
        "op_date": op_d,
        "settle": txt(r.get("settlement_date")),
        "start": st,
        "close": cl,
        "bjt_date": bj_st.get("date"),
        "bjt_start": bj_st.get("time"),
        "bjt_close": bj_cl.get("time"),
        "purpose": txt(r.get("operation_type")),
        "sec": txt(r.get("security_type")),
        "bucket": txt(r.get("maturity_bucket")),
        "limit": num(r.get("max_par_amt_redeemed")),
        "accepted": num(r.get("total_par_amt_accepted")),
        "offered": num(r.get("total_par_amt_offered")),
        "issues_accepted": num(r.get("nbr_issues_accepted")),
        "test": False,
    }


def build_buybacks():
    since = (us_today() - timedelta(days=366)).isoformat()
    raw = fetch_all(EP_BUYBACKS, {"filter": f"operation_date:gte:{since}", "sort": "-operation_date"})
    rows = [normalize_buyback(r) for r in raw if txt(r.get("operation_date"))]
    rows = [r for r in rows if r["purpose"] and r["bucket"]]
    classify_buybacks(rows)
    rows.sort(key=lambda r: (r["op_date"], r["bucket"]), reverse=True)
    return rows


# ───────────────────────── TGA ─────────────────────────
def build_tga():
    since = (us_today() - timedelta(days=150)).isoformat()
    raw = fetch_all(EP_TGA, {"filter": f"record_date:gte:{since}", "sort": "-record_date"}, page_size=10000)
    series = {}
    for r in raw:
        at = (txt(r.get("account_type")) or "")
        if "Closing Balance" not in at or "TGA" not in at:
            continue
        v = num(r.get("close_today_bal"))
        if v is None:
            v = num(r.get("open_today_bal"))  # 新版表结构里收盘余额在 open_today_bal
        if v is None:
            continue
        series[r["record_date"]] = v  # 单位：百万美元
    days = sorted(series)[-60:]
    pts = [{"d": d, "v": series[d] * 1e6 / YI} for d in days]  # 亿美元
    if not pts:
        raise RuntimeError("TGA 无数据")
    latest = pts[-1]
    wk = pts[-6] if len(pts) >= 6 else pts[0]
    delta = latest["v"] - wk["v"]
    return {"series": pts, "latest": latest, "week_ago": wk, "delta": delta,
            "delta_pct": (delta / wk["v"] * 100) if wk["v"] else 0}


# ───────────────────────── 缓存与刷新 ─────────────────────────
_lock = threading.Lock()
_state = {"refreshing": False}
_cache: dict = {}


def load_cache():
    global _cache
    if CACHE_FILE.exists():
        try:
            _cache = json.loads(CACHE_FILE.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            _cache = {}


def save_cache():
    tmp = CACHE_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(_cache, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, CACHE_FILE)


def refresh_all():
    """逐个数据源刷新；单个失败不影响其他，且保留上一次缓存。"""
    with _lock:
        if _state["refreshing"]:
            return
        _state["refreshing"] = True
    try:
        errors = {}
        for key, fn in (("auctions", build_auctions), ("buybacks", build_buybacks), ("tga", build_tga)):
            try:
                data = fn()
                _cache[key] = data
                _cache.setdefault("source_ok", {})[key] = datetime.now().isoformat(timespec="seconds")
            except Exception as e:  # noqa: BLE001
                errors[key] = str(e)[:200]
        if len(errors) < 3:
            _cache["updated_at"] = datetime.now().isoformat(timespec="seconds")
        _cache["errors"] = errors
        _cache["last_attempt"] = datetime.now().isoformat(timespec="seconds")
        save_cache()
    finally:
        _state["refreshing"] = False


def refresh_async():
    if not _state["refreshing"]:
        threading.Thread(target=refresh_all, daemon=True).start()


def _loop():
    while True:
        time.sleep(REFRESH_INTERVAL)
        try:
            refresh_all()
        except Exception:  # noqa: BLE001
            pass


# ───────────────────────── 桌面测试按钮的合成记录 ─────────────────────────
def make_test_record(kind: str) -> dict:
    today = us_today().isoformat()
    history = [dict(r) for r in _cache.get("buybacks", [])]

    def hist_stats(purpose, sec, bucket):
        cutoff = (us_today() - timedelta(days=90)).isoformat()
        g = [h for h in history if h["purpose"] == purpose and h["sec"] == sec and h["bucket"] == bucket]
        lims = [h["limit"] for h in g if h["limit"] and h["op_date"] >= cutoff]
        accs = [h["accepted"] for h in g if h["accepted"] is not None]
        return (max(lims) if lims else 1e10), percentile_value(accs, 80)

    if kind == "long":
        cap, p80 = hist_stats("Liquidity Support", "Nominal Coupons", "20Y to 30Y")
        limit = cap  # 不提额，专测“吃满+≥P80”
        acc = max(limit * 0.95, (p80 or 0) * 1.0)
        acc = min(acc, limit)
        spec = dict(purpose="Liquidity Support", sec="Nominal Coupons", bucket="20Y to 30Y", limit=limit, accepted=acc, offered=acc * 3.2)
    elif kind == "cash":
        cap, _ = hist_stats("Cash Management", "Nominal Coupons", "1Mo to 2Y")
        limit = max(cap, 125 * YI)
        spec = dict(purpose="Cash Management", sec="Nominal Coupons", bucket="1Mo to 2Y", limit=limit, accepted=120 * YI, offered=limit * 2.1)
    else:  # tips
        cap, _ = hist_stats("Liquidity Support", "TIPS", "1Y to 10Y")
        limit = cap
        spec = dict(purpose="Liquidity Support", sec="TIPS", bucket="1Y to 10Y", limit=limit, accepted=limit * 0.4, offered=limit * 1.2)
    rec = {
        "id": f"TEST-{kind}-{int(time.time() * 1000)}", "op_date": today, "settle": today,
        "start": "01:40 PM", "close": "02:00 PM",
        "bjt_date": et_to_bjt(today, "01:40 PM").get("date"),
        "bjt_start": et_to_bjt(today, "01:40 PM").get("time"),
        "bjt_close": et_to_bjt(today, "02:00 PM").get("time"),
        "issues_accepted": 12, "test": True, **spec,
    }
    # 合成记录放进“当日”，用真实历史作同组参照，走同一套判定函数
    rows = [h for h in history if h["op_date"] < today] + [rec]
    classify_buybacks(rows)
    return rec


# ───────────────────────── FastAPI ─────────────────────────
app = FastAPI(title="Treasury Monitor")


@app.on_event("startup")
def _startup():
    load_cache()
    refresh_async()
    threading.Thread(target=_loop, daemon=True).start()


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/data")
def get_data():
    d = dict(_cache)
    d["refreshing"] = _state["refreshing"]
    d["today"] = us_today().isoformat()
    d["server_time"] = datetime.now().isoformat(timespec="seconds")
    return JSONResponse(d)


@app.post("/api/refresh")
def post_refresh():
    refresh_async()
    return {"started": True}


@app.get("/api/test/{kind}")
def api_test(kind: str):
    if kind not in ("long", "cash", "tips"):
        return JSONResponse({"error": "bad kind"}, status_code=400)
    return make_test_record(kind)


app.mount("/", StaticFiles(directory=str(STATIC_DIR), html=True), name="static")

