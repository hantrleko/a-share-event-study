"""Client-ready multi-sheet Excel (.xlsx) workbook exporter using openpyxl."""

from __future__ import annotations

import io
from typing import Any

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill, Border, Side
from openpyxl.utils import get_column_letter


NAVY_FILL = PatternFill("solid", fgColor="0F2942")
SUBTLE_FILL = PatternFill("solid", fgColor="F1F5F9")
HEADER_FONT = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
TITLE_FONT = Font(name="Calibri", size=14, bold=True, color="0F2942")
BODY_FONT = Font(name="Calibri", size=10, color="0F172A")
BOLD_FONT = Font(name="Calibri", size=10, bold=True, color="0F172A")
THIN_BORDER = Border(
    bottom=Side(style="thin", color="E2E8F0"),
    top=Side(style="thin", color="E2E8F0"),
)


def _style_table(ws, start_row: int, headers: list[str], rows: list[list[Any]]) -> None:
    for col_idx, h in enumerate(headers, start=1):
        cell = ws.cell(row=start_row, column=col_idx, value=h)
        cell.fill = NAVY_FILL
        cell.font = HEADER_FONT
        cell.alignment = Alignment(horizontal="center" if col_idx > 1 else "left", vertical="center")
    ws.row_dimensions[start_row].height = 24

    for r_offset, rdata in enumerate(rows, start=1):
        r_idx = start_row + r_offset
        for c_idx, val in enumerate(rdata, start=1):
            cell = ws.cell(row=r_idx, column=c_idx, value=val)
            cell.font = BODY_FONT
            cell.border = THIN_BORDER
            if r_offset % 2 == 0:
                cell.fill = SUBTLE_FILL
            if isinstance(val, float):
                cell.number_format = "0.000"
                cell.alignment = Alignment(horizontal="right", vertical="center")
            elif isinstance(val, int):
                cell.number_format = "#,##0"
                cell.alignment = Alignment(horizontal="right", vertical="center")
            else:
                cell.alignment = Alignment(horizontal="left", vertical="center")


def _autofit(ws) -> None:
    for col in ws.columns:
        col_letter = get_column_letter(col[0].column)
        max_len = 10
        for cell in col:
            text = str(cell.value or "")
            # Approximate CJK width = 2
            width = sum(2 if ord(ch) > 127 else 1 for ch in text)
            if width + 3 > max_len:
                max_len = width + 3
        ws.column_dimensions[col_letter].width = min(max_len, 46)


def build_excel_bytes(payload: dict[str, Any], robustness: dict[str, Any] | None = None) -> bytes:
    wb = Workbook()
    meta = payload.get("meta", {})
    kpis = payload.get("kpis", {})
    insights = payload.get("insights", {})

    # 1. 执行摘要
    ws_sum = wb.active
    ws_sum.title = "执行摘要"
    ws_sum.cell(row=1, column=1, value=f"EF Lab · {meta.get('title', 'A 股事件研究报告')}").font = TITLE_FONT
    ws_sum.cell(
        row=2,
        column=1,
        value=f"模型：{meta.get('model_label_zh', meta.get('model'))} | 主窗口：{meta.get('regression_window_label')} | 生成时间：{meta.get('created_at', '')}",
    ).font = BODY_FONT

    kpi_rows = [
        ["有效事件数 (N)", kpis.get("n_events")],
        ["覆盖公司数", kpis.get("n_firms")],
        ["主窗口平均 CAR (百分点)", kpis.get("mean_car_pp")],
        ["主窗口 CAR 中位数 (百分点)", kpis.get("median_car_pp")],
        ["正收益胜率 (%)", kpis.get("win_rate_pct")],
        ["首选统计检验", meta.get("preferred_label_zh")],
        ["首选检验 t 值", kpis.get("preferred_t")],
        ["首选检验 p 值", kpis.get("preferred_p")],
        ["平均 BHAR (百分点)", kpis.get("mean_bhar_pp")],
        ["是否模拟样本", "是（仅供方法演练）" if meta.get("simulated") else "否（实证行情）"],
    ]
    _style_table(ws_sum, 4, ["核心指标", "数值 / 说明"], kpi_rows)
    row_cursor = 4 + len(kpi_rows) + 2
    ws_sum.cell(row=row_cursor, column=1, value="核心投研结论").font = BOLD_FONT
    for idx, line in enumerate(insights.get("executive_summary_zh", []), start=1):
        ws_sum.cell(row=row_cursor + idx, column=1, value=f"{idx}. {line}").font = BODY_FONT
    _autofit(ws_sum)

    # 2. 窗口检验
    ws_win = wb.create_sheet("窗口检验")
    win_headers = ["窗口", "N", "平均 CAR (pp)", "显著性", "首选检验", "首选 t", "首选 p", "BH p 值", "横截面 t", "BMP t", "KP t", "组合 t", "BHAR (pp)", "广义符号 z", "KP 秩 t"]
    win_rows = [
        [
            w["window"] + (" (预事件)" if w.get("is_anticipation") else ""),
            w["n"],
            w["mean_car_pp"],
            w["stars"],
            w["preferred_label"],
            w["t_preferred"],
            w["p_preferred"],
            w["p_bh"],
            w["t_cs"],
            w["t_bmp"],
            w["t_kp"],
            w["t_portfolio"],
            w["mean_bhar_pp"],
            w["t_sign"],
            w["t_corrado_kp"],
        ]
        for w in payload.get("window_tests", [])
    ]
    _style_table(ws_win, 1, win_headers, win_rows)
    ws_win.freeze_panes = "A2"
    _autofit(ws_win)

    # 3. 个股事件明细
    ws_ev = wb.create_sheet("个股事件明细")
    ev_headers = ["证券代码", "公司名称", "事件日期", "对齐交易日", "行业", "事件类型", "主窗口 CAR (pp)", "BHAR (pp)", "Alpha (pp)", "Beta", "涨跌停标记", "盘后顺延"]
    ev_rows = [
        [
            e["code"],
            e["firm_name"],
            e["event_date"],
            e["event_date_aligned"],
            e["industry"],
            e["event_type_label"],
            e["car_main"],
            e["bhar_main"],
            e["alpha"],
            e["beta"],
            "是" if e.get("limit_hit") else "否",
            "是" if e.get("after_close") else "否",
        ]
        for e in payload.get("event_panel", [])
    ]
    _style_table(ws_ev, 1, ev_headers, ev_rows)
    ws_ev.freeze_panes = "A2"
    _autofit(ws_ev)

    # 4. 分组统计
    ws_grp = wb.create_sheet("分组统计")
    grp_headers = ["分组维度", "组别", "N", "平均 CAR (pp)", "95% CI 下界", "95% CI 上界", "胜率 (%)", "显著性"]
    grp_rows = []
    for gdim, label in (("industry", "行业"), ("event_type", "事件类型")):
        for item in payload.get("group_bars", {}).get(gdim, []):
            grp_rows.append(
                [
                    label,
                    item["name"],
                    item["n"],
                    item["mean_car"],
                    item["ci_low"],
                    item["ci_high"],
                    item["win_rate_pct"],
                    item["stars"],
                ]
            )
    _style_table(ws_grp, 1, grp_headers, grp_rows)
    ws_grp.freeze_panes = "A2"
    _autofit(ws_grp)

    # 5. 回归与VIF
    ws_reg = wb.create_sheet("回归与VIF")
    reg = payload.get("regressions", {})
    models = reg.get("models", [])
    if models:
        reg_headers = ["解释变量", *[m["title"] for m in models]]
        reg_rows = []
        for term in reg.get("terms", []):
            t_label = reg.get("term_labels", {}).get(term, term)
            b_row = [t_label]
            se_row = ["  (标准误)"]
            for m in models:
                ent = m.get("entries", {}).get(term)
                if ent:
                    b_row.append(f"{ent['b']:.3f}{ent['stars']}" if ent["b"] is not None else "—")
                    se_row.append(f"({ent['se']:.3f})" if ent["se"] is not None else "")
                else:
                    b_row.append("")
                    se_row.append("")
            reg_rows.append(b_row)
            reg_rows.append(se_row)
        reg_rows.append(["观测数 N", *[m.get("n") for m in models]])
        reg_rows.append(["R²", *[m.get("r2") for m in models]])
        reg_rows.append(["行业固定效应", *["是" if m.get("fe_industry") else "否" for m in models]])
        reg_rows.append(["年份固定效应", *["是" if m.get("fe_year") else "否" for m in models]])
        reg_rows.append(["双向聚类", *["是" if m.get("two_way") else "否" for m in models]])
        _style_table(ws_reg, 1, reg_headers, reg_rows)
    else:
        ws_reg.cell(row=1, column=1, value="当前样本或变量不足 8 条有效观测，未生成横截面回归。").font = BODY_FONT
    _autofit(ws_reg)

    # 6. 稳健性与安慰剂
    ws_rob = wb.create_sheet("稳健性与安慰剂")
    rob_specs = (robustness or {}).get("specs", [])
    rob_headers = ["规格名称", "收益模型", "估计窗", "缩尾", "N", "平均 CAR (pp)", "首选检验", "首选 t", "p 值", "显著性"]
    rob_rows = [
        [
            s["label"],
            s["model_label"],
            s["estimation"],
            s["winsor"],
            s["n"],
            s["mean_car_pp"],
            s["preferred"],
            s["t_preferred"],
            s["p_preferred"],
            s["stars"],
        ]
        for s in rob_specs
    ]
    _style_table(ws_rob, 1, rob_headers, rob_rows)
    p_start = max(4, len(rob_rows) + 4)
    p_headers = ["安慰剂类型", "抽取次数", "真实 CAR (pp)", "空分布均值 (pp)", "P05 (pp)", "P95 (pp)", "百分位 (%)", "经验 p 值"]
    p_rows = [
        [
            p["label"],
            p["draws"],
            p["actual_pp"],
            p["null_mean_pp"],
            p["p05_pp"],
            p["p95_pp"],
            p["percentile"],
            p["p_value"],
        ]
        for p in payload.get("placebos", {}).values()
    ]
    _style_table(ws_rob, p_start, p_headers, p_rows)
    _autofit(ws_rob)

    # 7. 方法与参数
    ws_m = wb.create_sheet("方法与参数")
    ws_m.cell(row=1, column=1, value="中文方法学说明").font = BOLD_FONT
    ws_m.cell(row=2, column=1, value=payload.get("methods", {}).get("zh", "")).font = BODY_FONT
    ws_m.cell(row=4, column=1, value="English Methodology Note").font = BOLD_FONT
    ws_m.cell(row=5, column=1, value=payload.get("methods", {}).get("en", "")).font = BODY_FONT
    _autofit(ws_m)

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
