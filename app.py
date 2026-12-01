import os
import pandas as pd
import streamlit as st
import plotly.express as px
import plotly.graph_objects as go

from analytics.insights import build_all_insights

st.set_page_config(
    page_title="E-Commerce Clickstream Analyzer",
    page_icon="🛒",
    layout="wide",
    initial_sidebar_state="expanded",
)

st.markdown(
    """
    <style>
    .stMetric {
        background: linear-gradient(135deg, #1e2640 0%, #0f172a 100%);
        border: 1px solid #334155;
        border-radius: 12px;
        padding: 14px;
    }
    .source-pill-live {
        display:inline-block; padding:3px 10px; border-radius:999px;
        background:#064e3b; color:#34d399; font-size:12px; font-weight:700;
    }
    .source-pill-demo {
        display:inline-block; padding:3px 10px; border-radius:999px;
        background:#78350f; color:#fbbf24; font-size:12px; font-weight:700;
    }
    </style>
    """,
    unsafe_allow_html=True,
)


def badge_html(source):
    if source == "live":
        return '<span class="source-pill-live">● Live (cluster output)</span>'
    return '<span class="source-pill-demo">● Demo (fallback data)</span>'


def card_header(title, source):
    col_a, col_b = st.columns([4, 1])
    with col_a:
        st.subheader(title)
    with col_b:
        st.markdown(badge_html(source), unsafe_allow_html=True)


@st.cache_data(ttl=15)
def load_insights(data_dir=".", w_rev=0.50, w_v2c=0.25, w_c2p=0.25, min_support=0.00005):
    return build_all_insights(
        data_dir=data_dir,
        score_weights={"revenue": w_rev, "view_to_cart": w_v2c, "cart_to_purchase": w_c2p},
        min_support=min_support,
    )


def main():
    st.title("🛒 E-Commerce Clickstream Big Data Analyzer")
    st.sidebar.header("⚙️ Analyzer Controls")
    data_dir = st.sidebar.text_input("MapReduce Output Directory", value=".")
    w_rev = st.sidebar.slider("Score Weight: Revenue", 0.1, 0.8, 0.50, 0.05)
    w_v2c = st.sidebar.slider("Score Weight: View → Cart", 0.05, 0.6, 0.25, 0.05)
    w_c2p = st.sidebar.slider("Score Weight: Cart → Purchase", 0.05, 0.6, 0.25, 0.05)
    min_sup = st.sidebar.number_input("Min Support (Pairs)", min_value=0.00001, max_value=0.05, value=0.00005, step=0.00001, format="%.5f")

    if st.sidebar.button("🔄 Refresh Outputs"):
        st.cache_data.clear()

    data = load_insights(data_dir, w_rev, w_v2c, w_c2p, min_sup)
    src = data["source"]
    st.markdown(f"Data Source: {badge_html(src)} · Files: `{', '.join(data['files_loaded']) or 'fallback'}`", unsafe_allow_html=True)

    sess = data["funnel_comparison"]["session_level"]
    ev = data["funnel_comparison"]["event_level"]
    qual = data["quality_risk"]
    pi = data["product_intelligence"]
    cust = data["customer_behavior"]
    tl = data["time_location"]
    recs = data["recommendations"]

    tab_ov, tab_pi, tab_cust, tab_tl, tab_rec = st.tabs([
        "Overview",
        "Product Intelligence",
        "Customers",
        "Time & Location",
        "Recommendations",
    ])

    with tab_ov:
        card_header("Executive Session KPIs", src)
        c1, c2, c3, c4 = st.columns(4)
        with c1:
            st.metric("Valid Human Sessions", f"{sess['total_sessions']:,}")
            st.caption("Metric definition: Non-bot sessions from Job 2A/2B.")
        with c2:
            st.metric("Session Conversion Rate", f"{sess['conversion_rate']:.2f}%")
            st.caption("Metric definition: Purchasing sessions / total valid sessions.")
        with c3:
            st.metric("Session Cart Abandonment", f"{sess['cart_abandonment_rate']:.2f}%")
            st.caption("Metric definition: Carted sessions without purchase / carted sessions.")
        with c4:
            st.metric("Bot Sessions Excluded", f"{qual['bot_sessions_excluded']:,}")
            st.caption("Metric definition: Sessions with ≥20 events and >12 events/min.")

        card_header("Session-Based Conversion Funnel (Ordered Stages)", src)
        st.caption("Metric definition: Unique valid sessions reaching SEARCH → VIEW → ADD_TO_CART → PURCHASE.")
        stages = ["SEARCH", "VIEW", "ADD_TO_CART", "PURCHASE"]
        vals = [sess[s] for s in stages]
        fig_funnel = go.Figure(go.Funnel(y=stages, x=vals, textinfo="value+percent initial"))
        fig_funnel.update_layout(template="plotly_dark", margin=dict(l=20, r=20, t=20, b=20))
        st.plotly_chart(fig_funnel, use_container_width=True)
        st.info(
            f"**Event-level counts (for reference):** SEARCH `{ev['SEARCH']:,}` → VIEW `{ev['VIEW']:,}` → "
            f"ADD_TO_CART `{ev['ADD_TO_CART']:,}` → PURCHASE `{ev['PURCHASE']:,}`"
        )

    with tab_pi:
        card_header("Product Intelligence, Quadrants, Pareto ABC & Price Bands", src)
        st.caption("Metric definition: Median split Quadrants (Stars, Hidden gems, Traffic traps, Dogs) & 0–100 weighted Score.")
        df_p = pd.DataFrame(pi["products"])
        fig_q = px.scatter(
            df_p,
            x="views",
            y="conversion_rate",
            size="revenue",
            color="quadrant",
            hover_data=["product_id", "category", "product_score", "abc_class"],
            title=f"Median Views={pi['thresholds']['median_views']:,} | Median Conv={pi['thresholds']['median_conversion_rate']}%",
        )
        fig_q.update_layout(template="plotly_dark")
        st.plotly_chart(fig_q, use_container_width=True)

        st.dataframe(
            df_p[["product_id", "category", "price_band", "revenue_rank", "unit_rank", "rank_delta", "revenue", "units", "conversion_rate", "product_score", "highly_saleable", "abc_class", "quadrant"]],
            use_container_width=True,
        )

        col_a, col_b = st.columns(2)
        with col_a:
            card_header("Price-Band Performance by Category", src)
            st.dataframe(pd.DataFrame(pi["price_bands"]), use_container_width=True)
        with col_b:
            card_header("Frequently Bought Together (Lift > 1)", src)
            pairs = data["frequently_bought_together"]["pairs"]
            if pairs:
                st.dataframe(pd.DataFrame(pairs), use_container_width=True)
            else:
                st.write("No pairs meet current lift > 1 and min_support threshold.")

    with tab_cust:
        card_header("RFM Segmentation & Session Behavior", src)
        st.caption("Metric definition: RFM segments (Champions, Loyal, At-risk, One-time buyers) + session-based abandonment hot spots.")
        st.dataframe(pd.DataFrame(cust["rfm"]["segments"]), use_container_width=True)

        c1, c2 = st.columns(2)
        with c1:
            card_header("Device Traffic vs. Conversion Share Gap", src)
            df_d = pd.DataFrame(cust["device_gap"])
            fig_d = px.bar(df_d, x="device", y=["traffic_share_pct", "conversion_share_pct"], barmode="group")
            fig_d.update_layout(template="plotly_dark")
            st.plotly_chart(fig_d, use_container_width=True)
        with c2:
            card_header("Session Quality (Buyers vs Non-Buyers)", src)
            sq = cust["session_quality"]
            st.metric("Buyer Avg Duration / Events", f"{sq['buyers']['avg_duration_sec']}s / {sq['buyers']['avg_events_per_session']} ev")
            st.metric("Non-Buyer Avg Duration / Events", f"{sq['non_buyers']['avg_duration_sec']}s / {sq['non_buyers']['avg_events_per_session']} ev")

        card_header("Session Cart Abandonment Hot Spots", src)
        h1, h2, h3 = st.columns(3)
        h1.dataframe(pd.DataFrame(cust["abandonment_hotspots"]["by_category"]), use_container_width=True)
        h2.dataframe(pd.DataFrame(cust["abandonment_hotspots"]["by_device"]), use_container_width=True)
        h3.dataframe(pd.DataFrame(cust["abandonment_hotspots"]["by_city"]), use_container_width=True)

    with tab_tl:
        card_header("Time, IST Peaks, Best Category per City & 2σ Risk", src)
        st.caption("Metric definition: Hourly traffic anomalies flagged at |z| > 2.0; forecast uses 7-day moving average.")
        df_h = pd.DataFrame(qual["hourly_series"])
        fig_h = px.area(df_h, x="hour_utc", y="events", title=f"24h Bot-Filtered Traffic (μ+2σ = {qual['threshold_upper']:,})")
        fig_h.add_hline(y=qual["threshold_upper"], line_dash="dash", line_color="red")
        fig_h.update_layout(template="plotly_dark")
        st.plotly_chart(fig_h, use_container_width=True)

        c1, c2 = st.columns(2)
        with c1:
            st.dataframe(pd.DataFrame(tl["category_ist_peaks"] + tl["city_ist_peaks"]), use_container_width=True)
        with c2:
            st.dataframe(pd.DataFrame([{k: v for k, v in row.items() if k != "categories"} for row in tl["best_category_per_city"]]), use_container_width=True)

        card_header("Next-Day Demand Forecast (Top 5 Products)", src)
        st.caption(f"Method: {tl['demand_forecast']['method']} | Limits: {tl['demand_forecast']['limitations']}")
        st.dataframe(pd.DataFrame([{k: v for k, v in row.items() if k != "daily_series"} for row in tl["demand_forecast"]["top5_products"]]), use_container_width=True)

    with tab_rec:
        card_header("Ranked Business Recommendations", src)
        st.caption("Metric definition: Dynamic plain-English insights derived from MapReduce outputs, ranked by impact score.")
        for r in recs:
            st.markdown(f"**#{r['rank']} [{r['category']}]** — {r['text']} *(impact: {r['impact_score']:,.0f})*")


if __name__ == "__main__":
    main()
